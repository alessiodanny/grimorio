/**
 * The value of the collection over time (spec fase 10 §5), for the collection page: the market line
 * from the Cardmarket history of the products of the collection, the real line from the values the
 * price job saves every night, and the periods worked out by `valuePeriods`.
 */
import { createHash } from 'node:crypto';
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

/**
 * The view changes only when the prices change (a new index after the nightly job) or the collection
 * does: paging, filters and sorting reuse it. One entry per user, the most recent users kept.
 */
const CACHE_SIZE = 200;
const cache = new Map<
	string,
	{ builtAt: Date; signature: string; view: CollectionValueView | null }
>();
/**
 * The daily Cardmarket trends of each product, kept for the index they were read with: a change in
 * a collection (a copy more) reads only the products it adds. Nulls are -1 in the typed arrays.
 */
const PRODUCTS_SIZE = 20_000;
let productDaily: {
	builtAt: Date;
	map: Map<number, { normal: Int32Array; foil: Int32Array }>;
} | null = null;
/** The dates of the prices, read once per index (both scans grow with the history). */
let dates: { builtAt: Date; to: string | null; first: string | null } | null = null;

const signatureOf = (items: CollectionItemRow[]) =>
	createHash('sha1')
		.update(
			items
				.map((i) => `${i.printingId}:${i.finish}:${i.lang}:${i.condition}:${i.quantity}`)
				.join('|')
		)
		.digest('hex');

export async function collectionValue(
	sql: postgres.Sql,
	index: SearchIndex,
	userId: string,
	items: CollectionItemRow[]
): Promise<CollectionValueView | null> {
	if (items.length === 0) return null;
	const signature = signatureOf(items);
	const cached = cache.get(userId);
	if (cached && cached.builtAt === index.builtAt && cached.signature === signature)
		return cached.view;
	const view = await compute(sql, index, userId, items);
	cache.delete(userId);
	cache.set(userId, { builtAt: index.builtAt, signature, view });
	if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
	return view;
}

async function compute(
	sql: postgres.Sql,
	index: SearchIndex,
	userId: string,
	items: CollectionItemRow[]
): Promise<CollectionValueView | null> {
	if (dates?.builtAt !== index.builtAt) {
		const [row] = await sql<{ to: string | null; first: string | null }[]>`
			SELECT (SELECT max(date) FROM cardmarket_prices_current)::text AS to,
				(SELECT min(date) FROM cardmarket_price_history)::text AS first`;
		dates = { builtAt: index.builtAt, ...row };
	}
	const { to, first } = dates;
	if (!to) return null;
	const days = Array.from({ length: DAYS }, (_, i) => addDays(to, i - DAYS + 1));
	const start = days[0];

	// each row's printing and its Cardmarket product, from the index (as `loadIndex` maps it)
	// one series per printing and finish: language and condition do not change the Cardmarket price
	const rows = new Map<string, CollectionItemRow>();
	for (const item of items) {
		const key = `${item.printingId}:${item.finish}`;
		const seen = rows.get(key);
		rows.set(key, seen ? { ...seen, quantity: seen.quantity + item.quantity } : item);
	}
	const merged = [...rows.values()];
	const printingOf = (item: CollectionItemRow) =>
		index.byOracleId.get(item.oracleId)?.printings.find((p) => p.id === item.printingId);
	const rowPrintings = merged.map(printingOf);
	const products = [
		...new Set(rowPrintings.flatMap((p) => (p?.cmProduct == null ? [] : [p.cmProduct])))
	];

	if (productDaily?.builtAt !== index.builtAt)
		productDaily = { builtAt: index.builtAt, map: new Map() };
	const known = productDaily.map;
	const missing = products.filter((p) => !known.has(p));

	const [before, during, real] = await Promise.all([
		// the row in force on the first day: the primary key, one product at a time, newest first
		sql<HistoryRow[]>`
			SELECT p.id AS product, h.date, h.trend, h."trendFoil"
			FROM unnest(${missing}::int[]) AS p (id)
			CROSS JOIN LATERAL (
				SELECT h.date::text AS date, h.trend, h.trend_foil AS "trendFoil"
				FROM cardmarket_price_history h
				WHERE h.id_product = p.id AND h.date <= ${start}
				ORDER BY h.date DESC LIMIT 1
			) h`,
		// then only the rows where the trend changes: the history also keeps the days when only the
		// low or the 30-day average moved, about one row a day for the cards that sell
		sql<HistoryRow[]>`
			SELECT product, date, trend, "trendFoil" FROM (
				SELECT h.id_product AS product, h.date::text AS date, h.trend, h.trend_foil AS "trendFoil",
					row_number() OVER w AS n,
					(h.trend, h.trend_foil) IS DISTINCT FROM (lag(h.trend) OVER w, lag(h.trend_foil) OVER w)
						AS changed
				FROM cardmarket_price_history h
				WHERE h.id_product = ANY(${missing}) AND h.date > ${start}
				WINDOW w AS (PARTITION BY h.id_product ORDER BY h.date)
			) r
			WHERE n = 1 OR changed
			ORDER BY product, date`,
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
	const packed = (values: Array<number | null>) => Int32Array.from(values, (v) => v ?? -1);
	for (const product of missing) {
		const s = steps.get(product);
		known.delete(product);
		known.set(product, {
			normal: packed(s ? onDays(s.normal, days) : []),
			foil: packed(s ? onDays(s.foil, days) : [])
		});
	}
	while (known.size > PRODUCTS_SIZE) known.delete(known.keys().next().value!);
	const at = (values: Int32Array, i: number) =>
		i < values.length && values[i] >= 0 ? values[i] : null;

	const series: ItemSeries[] = merged.map((item, k) => {
		const printing = rowPrintings[k];
		const prices = printing?.cmProduct == null ? undefined : known.get(printing.cmProduct);
		// as `itemValue`: plain rows the plain trend, else the foil one; foil and etched the foil one
		const values: Array<number | null> = days.map((_, i) =>
			!prices
				? null
				: item.finish === 'nonfoil'
					? (at(prices.normal, i) ?? at(prices.foil, i))
					: at(prices.foil, i)
		);
		return {
			key: `${item.printingId}:${item.finish}`,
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
