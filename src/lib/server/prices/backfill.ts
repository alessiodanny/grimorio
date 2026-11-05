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
	check: { compared: number; median: number | null };
}

const BATCH_SIZE = 1000;

const digest = (value: unknown) => createHash('sha1').update(JSON.stringify(value)).digest('hex');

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
	const recent = await sql<{ product: number; date: string; trend: number | null }[]>`
		SELECT id_product AS product, date::text AS date, trend
		FROM cardmarket_price_history WHERE date >= ${OWN_HISTORY_SINCE} ORDER BY date`;
	const ours = new Map<number, Step[]>();
	for (const r of recent) {
		const steps = ours.get(r.product) ?? [];
		steps.push({ date: r.date, value: r.trend || null });
		ours.set(r.product, steps);
	}

	const rowsOf = (product: number, series: MtgjsonSeries) =>
		backfillRows(series, cutoffFor(firstOwn.get(product) ?? null));

	// pass 1: mapping, conflicts, the check, the months to partition
	const firstUuid = new Map<number, { uuid: string; digest: string }>();
	const pairs: Array<{ ours: number; theirs: number }> = [];
	const months = new Set<string>();
	let unmapped = 0;
	let conflicts = 0;
	let products = 0;
	for await (const { uuid, series } of readCardmarketPrices(pricesPath)) {
		const product = productOfUuid(uuid);
		if (product === undefined) {
			unmapped++;
			continue;
		}
		const rows = rowsOf(product, series);
		const seen = firstUuid.get(product);
		if (seen) {
			if (seen.digest !== digest(rows)) conflicts++;
			continue;
		}
		firstUuid.set(product, { uuid, digest: digest(rows) });
		if (rows.length > 0) products++;
		for (const row of rows) months.add(`${row.date.slice(0, 7)}-01`);

		// one pair per product: its first MTGJSON day from OWN_HISTORY_SINCE that we also priced
		const steps = compactSteps(ours.get(product) ?? []);
		for (const date of Object.keys(series.normal ?? {}).sort()) {
			if (date < OWN_HISTORY_SINCE) continue;
			const mine = valueAt(steps, date);
			const theirs = Math.round((series.normal?.[date] ?? 0) * 100);
			if (mine == null || mine <= 0 || theirs <= 0) continue;
			pairs.push({ ours: mine, theirs });
			break;
		}
	}

	const check = { compared: pairs.length, median: median(relativeDiffs(pairs)) };
	log(
		`[backfill] ${products} prodotti da scrivere, ${unmapped} senza corrispondenza, ${conflicts} conflitti; ` +
			`verifica su ${check.compared} prodotti, differenza mediana ${check.median ?? '-'}`
	);
	if (check.compared < minSample || check.median === null || check.median > maxMedian) {
		throw new BackfillCheckError(
			`Verifica MTGJSON non superata: ${check.compared} prodotti confrontabili (minimo ${minSample}), ` +
				`differenza mediana ${check.median === null ? '-' : `${(check.median * 100).toFixed(1)}%`} ` +
				`(massimo ${(maxMedian * 100).toFixed(1)}%). Nessuna riga scritta.`
		);
	}
	const result = { products, rows: 0, unmapped, conflicts, check };
	if (options.checkOnly) return result;

	// pass 2: the rows of each product's first MTGJSON card, in one transaction
	for (const month of [...months].sort())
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
			if (product === undefined || firstUuid.get(product)?.uuid !== uuid) continue;
			for (const row of rowsOf(product, series)) {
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
