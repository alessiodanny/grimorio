/**
 * One-off backfill of the Cardmarket history from MTGJSON (spec fase 10 §3). Two passes over the
 * prices file: the first checks that MTGJSON's Cardmarket retail is our trend (and reads the whole
 * file, so a broken one fails before any write), the second writes the rows in one transaction.
 */
import { createHash } from 'node:crypto';
import type postgres from 'postgres';
import { compactSteps, OWN_HISTORY_SINCE, valueAt, type Step } from '#lib/prices/history.ts';
import { ensureMonthPartitions } from '../import/partitions.ts';
import {
	backfillRows,
	cutoffFor,
	median,
	readCardmarketPrices,
	readScryfallIds,
	relativeDiffs,
	type DailyPrices,
	type MtgjsonSeries
} from './mtgjson.ts';

export class BackfillCheckError extends Error {}

export interface BackfillOptions {
	sql: postgres.Sql;
	pricesPath: string;
	identifiersPath: string;
	/** Only the check: nothing is written. */
	checkOnly?: boolean;
	/** Fewer comparable products than this stops the backfill. */
	minSample?: number;
	/** A median relative difference above this stops the backfill. */
	maxMedian?: number;
	log?: (message: string) => void;
}

export interface BackfillResult {
	/** Products with at least one row to write. */
	products: number;
	/** Rows inserted. */
	rows: number;
	/** MTGJSON cards with Cardmarket prices but no printing of ours with a Cardmarket product. */
	unmapped: number;
	/** Later MTGJSON cards of a product already seen, with different rows: dropped. */
	conflicts: number;
	/**
	 * Products with no history of ours: skipped, or their last MTGJSON price would stand to this day
	 * for a product Cardmarket no longer prices.
	 */
	withoutOwn: number;
	/** MTGJSON normal price against our trend: it gates the whole backfill. */
	check: { compared: number; median: number | null };
	/**
	 * MTGJSON foil price against our foil trend. Above the median limit it stops the backfill; with
	 * fewer than `minSample` products to compare the foil is not written (`written: false`).
	 */
	foilCheck: { compared: number; median: number | null; written: boolean };
}

const BATCH_SIZE = 1000;

const digest = (value: unknown) => createHash('sha1').update(JSON.stringify(value)).digest('hex');

type Pair = { ours: number; theirs: number };

/** The first MTGJSON day from OWN_HISTORY_SINCE that we also priced, as one pair; null without one. */
function firstPair(theirs: DailyPrices | undefined, ours: Step[]): Pair | null {
	for (const date of Object.keys(theirs ?? {}).sort()) {
		if (date < OWN_HISTORY_SINCE) continue;
		const mine = valueAt(ours, date);
		const price = Math.round((theirs?.[date] ?? 0) * 100);
		if (mine != null && mine > 0 && price > 0) return { ours: mine, theirs: price };
	}
	return null;
}

const percent = (value: number | null) => (value === null ? '-' : `${(value * 100).toFixed(1)}%`);

export async function runBackfill(options: BackfillOptions): Promise<BackfillResult> {
	const { sql, pricesPath, minSample = 1000, maxMedian = 0.05, log = () => {} } = options;

	const scryfallIds = await readScryfallIds(options.identifiersPath);
	const printings = await sql<{ id: string; product: number }[]>`
		SELECT id, cardmarket_id AS product FROM printings WHERE cardmarket_id IS NOT NULL`;
	const productOf = new Map(printings.map((p) => [p.id, p.product]));
	const productOfUuid = (uuid: string) => productOf.get(scryfallIds.get(uuid) ?? '');

	// read before any write: on a second run the backfilled rows are ours, so nothing is cut again
	const firstOwn = new Map(
		(
			await sql<{ product: number; first: string }[]>`
				SELECT id_product AS product, min(date)::text AS first
				FROM cardmarket_price_history GROUP BY id_product`
		).map((r) => [r.product, r.first])
	);
	const recent = await sql<
		{ product: number; date: string; trend: number | null; trendFoil: number | null }[]
	>`
		SELECT id_product AS product, date::text AS date, trend, trend_foil AS "trendFoil"
		FROM cardmarket_price_history WHERE date >= ${OWN_HISTORY_SINCE} ORDER BY date`;
	const ours = new Map<number, { normal: Step[]; foil: Step[] }>();
	for (const r of recent) {
		const steps = ours.get(r.product) ?? { normal: [], foil: [] };
		// a zero trend is Cardmarket's "no sales"
		steps.normal.push({ date: r.date, value: r.trend || null });
		steps.foil.push({ date: r.date, value: r.trendFoil || null });
		ours.set(r.product, steps);
	}

	const rowsOf = (product: number, series: MtgjsonSeries, withFoil: boolean) =>
		backfillRows(
			withFoil ? series : { normal: series.normal },
			cutoffFor(firstOwn.get(product) ?? null)
		);

	// pass 1: mapping, conflicts, the checks, the months to partition
	const firstUuid = new Map<number, { uuid: string; digest: string }>();
	const pairs: { normal: Pair[]; foil: Pair[] } = { normal: [], foil: [] };
	const months = { normal: new Set<string>(), all: new Set<string>() };
	const products = { normal: 0, all: 0 };
	let unmapped = 0;
	let conflicts = 0;
	let withoutOwn = 0;
	for await (const { uuid, series } of readCardmarketPrices(pricesPath)) {
		const product = productOfUuid(uuid);
		if (product === undefined) {
			unmapped++;
			continue;
		}
		const all = rowsOf(product, series, true);
		const seen = firstUuid.get(product);
		if (seen) {
			if (seen.digest !== digest(all)) conflicts++;
			continue;
		}
		firstUuid.set(product, { uuid, digest: digest(all) });
		if (!firstOwn.has(product)) {
			withoutOwn++;
			continue;
		}
		const normal = rowsOf(product, series, false);
		if (normal.length > 0) products.normal++;
		if (all.length > 0) products.all++;
		for (const row of normal) months.normal.add(`${row.date.slice(0, 7)}-01`);
		for (const row of all) months.all.add(`${row.date.slice(0, 7)}-01`);

		const steps = ours.get(product);
		const normalPair = steps && firstPair(series.normal, compactSteps(steps.normal));
		const foilPair = steps && firstPair(series.foil, compactSteps(steps.foil));
		if (normalPair) pairs.normal.push(normalPair);
		if (foilPair) pairs.foil.push(foilPair);
	}

	const check = { compared: pairs.normal.length, median: median(relativeDiffs(pairs.normal)) };
	const foilMedian = median(relativeDiffs(pairs.foil));
	const foilCompared = pairs.foil.length;
	log(
		`[backfill] ${unmapped} senza corrispondenza, ${conflicts} conflitti, ${withoutOwn} senza storico nostro; ` +
			`verifica su ${check.compared} prodotti (differenza mediana ${percent(check.median)}), ` +
			`foil su ${foilCompared} (${percent(foilMedian)})`
	);
	const stop = (what: string, compared: number, value: number | null) =>
		new BackfillCheckError(
			`Verifica MTGJSON non superata (${what}): ${compared} prodotti confrontabili (minimo ${minSample}), ` +
				`differenza mediana ${percent(value)} (massimo ${percent(maxMedian)}). Nessuna riga scritta.`
		);
	if (check.compared < minSample || check.median === null || check.median > maxMedian)
		throw stop('normale', check.compared, check.median);
	// enough foil to tell, and a different measure: stop; too little to tell: no foil written
	if (foilCompared >= minSample && foilMedian !== null && foilMedian > maxMedian)
		throw stop('foil', foilCompared, foilMedian);
	const withFoil = foilCompared >= minSample;
	const foilCheck = { compared: foilCompared, median: foilMedian, written: withFoil };

	const result: BackfillResult = {
		products: withFoil ? products.all : products.normal,
		rows: 0,
		unmapped,
		conflicts,
		withoutOwn,
		check,
		foilCheck
	};
	log(`[backfill] ${result.products} prodotti da scrivere${withFoil ? '' : ', senza i foil'}`);
	if (options.checkOnly) return result;

	// pass 2: the rows of each product's first MTGJSON card, in one transaction
	for (const month of [...(withFoil ? months.all : months.normal)].sort())
		await ensureMonthPartitions(sql, month, 'cardmarket_price_history');
	result.rows = await sql.begin(async (tx) => {
		let inserted = 0;
		let batch: Array<{
			id_product: number;
			trend: number | null;
			trend_foil: number | null;
			date: string;
		}> = [];
		const flush = async () => {
			if (batch.length === 0) return;
			const written = await tx`
				INSERT INTO cardmarket_price_history ${tx(batch, 'id_product', 'trend', 'trend_foil', 'date')}
				ON CONFLICT (id_product, date) DO NOTHING`;
			inserted += written.count;
			batch = [];
		};
		for await (const { uuid, series } of readCardmarketPrices(pricesPath)) {
			const product = productOfUuid(uuid);
			if (product === undefined || !firstOwn.has(product)) continue;
			if (firstUuid.get(product)?.uuid !== uuid) continue;
			for (const row of rowsOf(product, series, withFoil)) {
				batch.push({
					id_product: product,
					trend: row.trend,
					trend_foil: row.trendFoil,
					date: row.date
				});
				if (batch.length >= BATCH_SIZE) await flush();
			}
		}
		await flush();
		return inserted;
	});
	log(`[backfill] ${result.rows} righe scritte`);
	return result;
}
