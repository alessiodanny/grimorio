/**
 * MTGJSON prices for the one-off backfill of the Cardmarket history (spec fase 10 §3): the trend of
 * the 90 days MTGJSON keeps, before our own history, in the change-only format of fase 2 §5.2.
 */
import { OWN_HISTORY_SINCE } from '#lib/prices/history.ts';

/** `YYYY-MM-DD` → EUR. */
export type DailyPrices = Record<string, number>;

/** `paper.cardmarket.retail` of one MTGJSON card. */
export interface MtgjsonSeries {
	normal?: DailyPrices;
	foil?: DailyPrices;
}

export interface BackfillRow {
	date: string;
	trend: number | null;
	trendFoil: number | null;
}

/** Days before this are backfilled: our first day for the product, never after OWN_HISTORY_SINCE. */
export function cutoffFor(firstOwn: string | null): string {
	return firstOwn !== null && firstOwn < OWN_HISTORY_SINCE ? firstOwn : OWN_HISTORY_SINCE;
}

/** Euro cents; zero or less is Cardmarket's "no sales", so no value. */
const cents = (eur: number | undefined): number | null | undefined =>
	eur === undefined ? undefined : eur > 0 ? Math.round(eur * 100) : null;

/**
 * The history rows of one product before `cutoff`: a row only when the pair (trend, trend foil)
 * changes. A day missing from a finish keeps that finish's last value; a no-value day keeps it too,
 * so no empty row is invented.
 */
export function backfillRows(series: MtgjsonSeries, cutoff: string): BackfillRow[] {
	const normal = series.normal ?? {};
	const foil = series.foil ?? {};
	const dates = [...new Set([...Object.keys(normal), ...Object.keys(foil)])]
		.filter((date) => date < cutoff)
		.sort();
	const rows: BackfillRow[] = [];
	let trend: number | null = null;
	let trendFoil: number | null = null;
	for (const date of dates) {
		trend = cents(normal[date]) ?? trend;
		trendFoil = cents(foil[date]) ?? trendFoil;
		if (trend === null && trendFoil === null) continue;
		const last = rows.at(-1);
		if (last && last.trend === trend && last.trendFoil === trendFoil) continue;
		rows.push({ date, trend, trendFoil });
	}
	return rows;
}

/** |theirs − ours| / ours for each pair with a price of ours. */
export function relativeDiffs(pairs: Array<{ ours: number; theirs: number }>): number[] {
	return pairs.filter((p) => p.ours !== 0).map((p) => Math.abs(p.theirs - p.ours) / p.ours);
}

export function median(values: number[]): number | null {
	if (values.length === 0) return null;
	const sorted = [...values].sort((a, b) => a - b);
	const mid = sorted.length >> 1;
	return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
