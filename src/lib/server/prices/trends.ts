/**
 * The 30-day trend of every printing and finish (spec fase 10 §4.1), written each night by the price
 * job into `price_trends` for the lists, only where it moved by ±10% or more (what the lists show). The same steps as the card page (`getPriceHistory`) and the
 * same rule (`trendOf`, then `pickTrend`), so the two numbers agree. The history is read one key at
 * a time through a cursor: it can be tens of millions of rows.
 */
import type postgres from 'postgres';
import { compactSteps, pickTrend, trendOf, type Step, type Trend } from '#lib/prices/history.ts';

const BATCH_SIZE = 1000;

// The ORDER BY names the table's columns (`h.date`), not the `date::text` alias: so it is the
// primary key's order, read as a merge of index scans, never a sort of the whole history.

type Finishes = { normal: Trend | null; foil: Trend | null };

/** `trendOf` of each key's steps, for rows ordered by key and date. */
async function trendsByKey<R extends { date: string }>(
	rows: AsyncIterable<R[]>,
	keyOf: (row: R) => string,
	valuesOf: (row: R) => Array<[keyof Finishes, number | null]>,
	today: string
): Promise<Map<string, Finishes>> {
	const out = new Map<string, Finishes>();
	let key: string | null = null;
	let steps: Record<keyof Finishes, Step[]> = { normal: [], foil: [] };
	const flush = () => {
		if (key === null) return;
		const normal = trendOf(compactSteps(steps.normal), today);
		const foil = trendOf(compactSteps(steps.foil), today);
		if (normal || foil) out.set(key, { normal, foil });
	};
	for await (const batch of rows)
		for (const row of batch) {
			const k = keyOf(row);
			if (k !== key) {
				flush();
				key = k;
				steps = { normal: [], foil: [] };
			}
			for (const [finish, value] of valuesOf(row)) steps[finish].push({ date: row.date, value });
		}
	flush();
	return out;
}

export async function computeTrends(
	sql: postgres.Sql
): Promise<{ rows: number; date: string | null }> {
	// "today" of the card page: the date of the latest prices
	const [{ date }] = await sql<{ date: string | null }[]>`
		SELECT greatest(
			(SELECT max(date) FROM cardmarket_prices_current),
			(SELECT max(date) FROM cardtrader_prices_current)
		)::text AS date`;
	if (date === null) return { rows: 0, date: null };

	// a zero trend is Cardmarket's "no sales", as on the card page
	const cardmarket = await trendsByKey(
		sql<{ product: number; date: string; trend: number | null; trendFoil: number | null }[]>`
			SELECT h.id_product AS product, h.date::text AS date, h.trend, h.trend_foil AS "trendFoil"
			FROM cardmarket_price_history h ORDER BY h.id_product, h.date`.cursor(BATCH_SIZE),
		(r) => String(r.product),
		(r) => [
			['normal', r.trend || null],
			['foil', r.trendFoil || null]
		],
		date
	);
	const cardtrader = await trendsByKey(
		sql<{ printingId: string; foil: boolean; date: string; min: number | null }[]>`
			SELECT h.printing_id AS "printingId", h.foil, h.date::text AS date, h.min
			FROM cardtrader_price_history h ORDER BY h.printing_id, h.foil, h.date`.cursor(BATCH_SIZE),
		(r) => r.printingId,
		(r) => [[r.foil ? 'foil' : 'normal', r.min]],
		date
	);

	// the Cardmarket product of every printing, as `loadIndex` finds it
	const printings = await sql<{ id: string; product: number | null }[]>`
		WITH ids AS (
			SELECT set_code, collector_number, min(cardmarket_id) AS id
			FROM printings WHERE cardmarket_id IS NOT NULL
			GROUP BY set_code, collector_number
		)
		SELECT p.id, coalesce(p.cardmarket_id, ids.id) AS product
		FROM printings p
		LEFT JOIN ids ON ids.set_code = p.set_code AND ids.collector_number = p.collector_number`;

	const rows: Array<{
		printing_id: string;
		foil: boolean;
		change: number;
		days: number;
		source: string;
		date: string;
	}> = [];
	for (const p of printings) {
		const cm = p.product === null ? undefined : cardmarket.get(String(p.product));
		const ct = cardtrader.get(p.id);
		for (const finish of ['normal', 'foil'] as const) {
			const trend = pickTrend(cm?.[finish] ?? null, ct?.[finish] ?? null);
			// the lists show only rises and falls from ±10%: a stable trend is no row
			if (trend && trend.direction !== 'flat')
				rows.push({
					printing_id: p.id,
					foil: finish === 'foil',
					change: trend.change,
					days: trend.days,
					source: trend.source,
					date
				});
		}
	}

	await sql.begin(async (tx) => {
		await tx`DELETE FROM price_trends`;
		for (let i = 0; i < rows.length; i += BATCH_SIZE)
			await tx`INSERT INTO price_trends ${tx(
				rows.slice(i, i + BATCH_SIZE),
				'printing_id',
				'foil',
				'change',
				'days',
				'source',
				'date'
			)}`;
	});
	return { rows: rows.length, date };
}
