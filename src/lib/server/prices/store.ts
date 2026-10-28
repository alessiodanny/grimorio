/**
 * Writes the prices of the day (spec fase 2 §4-5): the `*_current` table of the source is replaced,
 * and only what changed goes into the partitioned history, plus an empty row for each price that
 * disappeared. Everything happens in one transaction, after a sanity check against yesterday.
 */
import type postgres from 'postgres';
import { BATCH_SIZE } from '../import/staging.ts';
import { ensureMonthPartitions, type PartitionedTable } from '../import/partitions.ts';
import type { CardmarketPrice } from './cardmarket.ts';
import type { CtBlueprint } from './cardtrader-client.ts';
import type { CtMinimum } from './cardtrader.ts';

/** A source fails when it has fewer rows with a price than this share of yesterday's. */
export const MIN_SHARE = 0.7;

export class SanityError extends Error {}

export interface StoreResult {
	/** Rows with a price written to the current table. */
	rows: number;
	/** Rows written to (or replaced in) the history for `today`. */
	historyRows: number;
	/** Rows of the current table before this run. */
	previousRows: number;
}

type Row = Record<string, string | number | boolean | null | number[]>;

interface PriceTable {
	current: string;
	history: PartitionedTable;
	key: string[];
	values: string[];
	/** Values whose change makes a new history row (the others just follow). */
	compared: string[];
	/** SQL expression of each value in the empty row of a vanished price (`c` is the current row). */
	vanished: Record<string, string>;
}

const CARDMARKET: PriceTable = {
	current: 'cardmarket_prices_current',
	history: 'cardmarket_price_history',
	key: ['id_product'],
	values: ['low', 'trend', 'avg30', 'low_foil', 'trend_foil', 'avg30_foil'],
	compared: ['low', 'trend', 'avg30', 'low_foil', 'trend_foil', 'avg30_foil'],
	vanished: {
		low: 'NULL',
		trend: 'NULL',
		avg30: 'NULL',
		low_foil: 'NULL',
		trend_foil: 'NULL',
		avg30_foil: 'NULL'
	}
};

const CARDTRADER: PriceTable = {
	current: 'cardtrader_prices_current',
	history: 'cardtrader_price_history',
	key: ['printing_id', 'foil'],
	values: ['min', 'min_zero', 'count', 'blueprint_id'],
	// `count` moves every day with the offers: alone it is not worth a history row
	compared: ['min', 'min_zero'],
	vanished: { min: 'NULL', min_zero: 'NULL', count: '0', blueprint_id: 'c.blueprint_id' }
};

async function store(
	sql: postgres.Sql,
	table: PriceTable,
	rows: Row[],
	today: string,
	extra?: (tx: postgres.TransactionSql) => Promise<void>
): Promise<StoreResult> {
	await ensureMonthPartitions(sql, today, table.history);
	const { current, history, key, values, compared, vanished } = table;
	const columns = [...key, ...values, 'date'];
	const temp = `${current}_today`;
	const sameKey = key.map((k) => `t.${k} = c.${k}`).join(' AND ');
	const list = (alias: string, cols: string[]) => cols.map((col) => `${alias}.${col}`).join(', ');

	return (await sql.begin(async (tx) => {
		const [{ n: previousRows }] = await tx.unsafe<{ n: number }[]>(
			`SELECT count(*)::int AS n FROM ${current}`
		);
		if (previousRows > 0 && rows.length < previousRows * MIN_SHARE) {
			throw new SanityError(
				`Controllo di sanità: ${rows.length} prezzi in ${current} contro ${previousRows} di ieri`
			);
		}

		await tx.unsafe(`CREATE TEMP TABLE ${temp} (LIKE ${current}) ON COMMIT DROP`);
		const dated: Row[] = rows.map((row) => ({ ...row, date: today }));
		for (let i = 0; i < dated.length; i += BATCH_SIZE) {
			await tx`INSERT INTO ${tx(temp)} ${tx(dated.slice(i, i + BATCH_SIZE), ...columns)}`;
		}

		const changed = await tx.unsafe(
			`INSERT INTO ${history} (${columns.join(', ')})
			 SELECT ${list('t', columns)}
			 FROM ${temp} t LEFT JOIN ${current} c ON ${sameKey}
			 WHERE c.${key[0]} IS NULL OR (${list('t', compared)}) IS DISTINCT FROM (${list('c', compared)})
			 UNION ALL
			 SELECT ${list('c', key)}, ${values.map((v) => vanished[v]).join(', ')}, $1::date
			 FROM ${current} c
			 WHERE NOT EXISTS (SELECT 1 FROM ${temp} t WHERE ${sameKey})
			 ON CONFLICT (${[...key, 'date'].join(', ')})
			 DO UPDATE SET ${values.map((v) => `${v} = EXCLUDED.${v}`).join(', ')}`,
			[today]
		);

		await tx.unsafe(`DELETE FROM ${current}`);
		await tx.unsafe(`INSERT INTO ${current} SELECT * FROM ${temp}`);
		await extra?.(tx);
		return { rows: rows.length, historyRows: changed.count, previousRows };
	})) as StoreResult;
}

/** Stores today's Cardmarket price guide. */
export function storeCardmarket(
	sql: postgres.Sql,
	prices: CardmarketPrice[],
	today: string
): Promise<StoreResult> {
	const rows = prices.map((p) => ({
		id_product: p.idProduct,
		low: p.low,
		trend: p.trend,
		avg30: p.avg30,
		low_foil: p.lowFoil,
		trend_foil: p.trendFoil,
		avg30_foil: p.avg30Foil
	}));
	return store(sql, CARDMARKET, rows, today);
}

/** Stores today's CardTrader minima (those with a price) and rewrites the blueprints. */
export function storeCardTrader(
	sql: postgres.Sql,
	minima: (CtMinimum & { printingId: string })[],
	blueprints: CtBlueprint[],
	today: string,
	/** More work in the same transaction (the optimizer's offers, spec fase 5 §10). */
	also?: (tx: postgres.TransactionSql) => Promise<void>
): Promise<StoreResult> {
	const rows = minima
		.filter((m) => m.min !== null)
		.map((m) => ({
			printing_id: m.printingId,
			foil: m.foil,
			min: m.min,
			min_zero: m.minZero,
			count: m.count,
			blueprint_id: m.blueprintId
		}));
	return store(sql, CARDTRADER, rows, today, async (tx) => {
		await tx.unsafe('DELETE FROM cardtrader_blueprints');
		const all = blueprints.map((b) => ({
			id: b.id,
			expansion_id: b.expansionId,
			scryfall_id: b.scryfallId,
			name: b.name,
			version: b.version,
			card_market_ids: b.cardMarketIds
		}));
		for (let i = 0; i < all.length; i += BATCH_SIZE) {
			await tx`INSERT INTO cardtrader_blueprints ${tx(all.slice(i, i + BATCH_SIZE))}`;
		}
		await also?.(tx);
	});
}
