/**
 * The value of the collection over time (spec fase 10 §5), for the collection page: the market line
 * from the Cardmarket history of the products of the collection, the real line from the values the
 * price job saves every night, and the periods worked out by `valuePeriods`.
 */
import type postgres from 'postgres';
import {
	valuePeriods,
	VALUE_RANGES,
	type ItemSeries,
	type PeriodView,
	type ValueRange
} from '#lib/collection/value-history.ts';
import { addDays, type Step } from '#lib/prices/history.ts';
import type { CollectionItemRow } from '../collection/repo.ts';
import { collectionTotals } from '../collection/value.ts';
import type { SearchIndex } from '../index/build.ts';

export interface CollectionValueView {
	/** Cents: the Cardmarket total of the collection page. */
	today: number;
	/** First day with a saved real value, or null. */
	realSince: string | null;
	periods: Record<ValueRange, PeriodView & { real: Array<number | null> }>;
}

const DAYS = 365;

/** One value per day of `days` (sorted, consecutive): `sampleDaily` without building a date per day. */
function onDays(steps: Step[], days: string[]): Array<number | null> {
	const out: Array<number | null> = new Array(days.length);
	let i = 0;
	let value: number | null = null;
	for (let d = 0; d < days.length; d++) {
		while (i < steps.length && steps[i].date <= days[d]) value = steps[i++].value;
		out[d] = value;
	}
	return out;
}

type HistoryRow = { product: number; date: string; trend: number | null; trendFoil: number | null };

export async function collectionValue(
	sql: postgres.Sql,
	index: SearchIndex,
	userId: string,
	items: CollectionItemRow[]
): Promise<CollectionValueView | null> {
	if (items.length === 0) return null;
	const [{ to, first }] = await sql<{ to: string | null; first: string | null }[]>`
		SELECT (SELECT max(date) FROM cardmarket_prices_current)::text AS to,
			(SELECT min(date) FROM cardmarket_price_history)::text AS first`;
	if (!to) return null;
	const days = Array.from({ length: DAYS }, (_, i) => addDays(to, i - DAYS + 1));
	const start = days[0];

	// each row's printing and its Cardmarket product, from the index (as `loadIndex` maps it)
	const printingOf = (item: CollectionItemRow) =>
		index.byOracleId.get(item.oracleId)?.printings.find((p) => p.id === item.printingId);
	const rowPrintings = items.map(printingOf);
	const products = [
		...new Set(rowPrintings.flatMap((p) => (p?.cmProduct == null ? [] : [p.cmProduct])))
	];

	// the value in force on the first day, then every change; ordered by the table's columns, not the
	// `date::text` alias, so the primary key gives the order
	const [before, during, real] = await Promise.all([
		sql<HistoryRow[]>`
			SELECT DISTINCT ON (h.id_product) h.id_product AS product, h.date::text AS date, h.trend,
				h.trend_foil AS "trendFoil"
			FROM cardmarket_price_history h
			WHERE h.id_product = ANY(${products}) AND h.date <= ${start}
			ORDER BY h.id_product, h.date DESC`,
		sql<HistoryRow[]>`
			SELECT h.id_product AS product, h.date::text AS date, h.trend, h.trend_foil AS "trendFoil"
			FROM cardmarket_price_history h
			WHERE h.id_product = ANY(${products}) AND h.date > ${start}
			ORDER BY h.id_product, h.date`,
		sql<{ date: string; value: number }[]>`
			SELECT d.date::text AS date, d.value_cents::float8 AS value
			FROM collection_value_daily d WHERE d.user_id = ${userId} ORDER BY d.date`
	]);

	// a zero trend is Cardmarket's "no sales"
	const steps = new Map<number, { normal: Step[]; foil: Step[] }>();
	for (const r of [...before, ...during]) {
		const s = steps.get(r.product) ?? { normal: [], foil: [] };
		s.normal.push({ date: r.date, value: r.trend || null });
		s.foil.push({ date: r.date, value: r.trendFoil || null });
		steps.set(r.product, s);
	}
	const daily = new Map<number, { normal: Array<number | null>; foil: Array<number | null> }>();
	for (const [product, s] of steps)
		daily.set(product, {
			normal: onDays(s.normal, days),
			foil: onDays(s.foil, days)
		});

	const series: ItemSeries[] = items.map((item, k) => {
		const printing = rowPrintings[k];
		const prices = printing?.cmProduct == null ? undefined : daily.get(printing.cmProduct);
		// as `itemValue`: plain rows the plain trend, else the foil one; foil and etched the foil one
		const values: Array<number | null> = !prices
			? days.map(() => null)
			: item.finish === 'nonfoil'
				? prices.normal.map((v, i) => v ?? prices.foil[i])
				: prices.foil;
		return {
			key: `${item.printingId}:${item.finish}:${item.lang}:${item.condition}`,
			name: index.byOracleId.get(item.oracleId)?.name ?? item.cardName,
			set: printing?.set ?? '',
			cn: printing?.cn ?? '',
			finish: item.finish,
			quantity: item.quantity,
			daily: values
		};
	});

	const realByDay = new Map(real.map((r) => [r.date, r.value]));
	const periods = valuePeriods(series, days, first ?? to);
	return {
		today: Math.round(collectionTotals(index, items).cm * 100),
		realSince: real[0]?.date ?? null,
		periods: Object.fromEntries(
			VALUE_RANGES.map((range) => [
				range,
				{ ...periods[range], real: periods[range].days.map((d) => realByDay.get(d) ?? null) }
			])
		) as CollectionValueView['periods']
	};
}
