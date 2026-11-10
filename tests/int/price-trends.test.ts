import { beforeEach, describe, expect, it } from 'vitest';
import { priceTrendOf } from '../../src/lib/prices/history.ts';
import { ensureMonthPartitions } from '../../src/lib/server/import/partitions.ts';
import { getPriceHistory } from '../../src/lib/server/pages/price-history.ts';
import { computeTrends } from '../../src/lib/server/prices/trends.ts';
import { useSeededDb } from './seed';

const seeded = useSeededDb();

const sqlOf = () => seeded().ctx.sql;

async function rows() {
	return sqlOf()`
		SELECT printing_id, foil, change, days, source, date::text AS date
		FROM price_trends ORDER BY printing_id, foil`;
}

/** A seeded printing with a Cardmarket product of its own. */
async function printingWithProduct() {
	const [p] = await sqlOf()<{ id: string; product: number }[]>`
		SELECT id, cardmarket_id AS product FROM printings
		WHERE cardmarket_id IS NOT NULL AND lang = 'en' ORDER BY id LIMIT 1`;
	return p;
}

async function cmHistory(product: number, rows: Array<[string, number | null, number | null]>) {
	for (const [date, trend, trendFoil] of rows)
		await sqlOf()`
			INSERT INTO cardmarket_price_history (id_product, trend, trend_foil, date)
			VALUES (${product}, ${trend}, ${trendFoil}, ${date})`;
}

async function ctHistory(printingId: string, foil: boolean, rows: Array<[string, number]>) {
	for (const [date, min] of rows)
		await sqlOf()`
			INSERT INTO cardtrader_price_history (printing_id, foil, min, count, blueprint_id, date)
			VALUES (${printingId}, ${foil}, ${min}, 1, 1, ${date})`;
}

async function currentDates(
	cm: string | null,
	ct: string | null,
	product: number,
	printingId: string
) {
	if (cm)
		await sqlOf()`
			INSERT INTO cardmarket_prices_current (id_product, trend, date) VALUES (${product}, 130, ${cm})`;
	if (ct)
		await sqlOf()`
			INSERT INTO cardtrader_prices_current (printing_id, foil, min, count, blueprint_id, date)
			VALUES (${printingId}, true, 150, 1, 1, ${ct})`;
}

describe('computeTrends', () => {
	beforeEach(async () => {
		await sqlOf()`TRUNCATE cardmarket_price_history, cardtrader_price_history,
			cardmarket_prices_current, cardtrader_prices_current, price_trends`;
		for (const month of ['2026-09-01', '2026-10-01'])
			for (const table of ['cardmarket_price_history', 'cardtrader_price_history'] as const)
				await ensureMonthPartitions(sqlOf(), month, table);
	});

	it('one row per printing and finish with a trend, Cardmarket of the product first', async () => {
		const p = await printingWithProduct();
		await cmHistory(p.product, [
			['2026-09-20', 100, null],
			['2026-10-10', 130, null]
		]);
		await ctHistory(p.id, true, [
			['2026-10-01', 200],
			['2026-10-20', 150]
		]);
		await currentDates('2026-10-29', '2026-10-29', p.product, p.id);

		const out = await computeTrends(sqlOf());
		const mine = (await rows()).filter((r) => r.printing_id === p.id);
		expect(mine).toEqual([
			{
				printing_id: p.id,
				foil: false,
				change: expect.closeTo(0.3),
				days: 30,
				source: 'cardmarket',
				date: '2026-10-29'
			},
			{
				printing_id: p.id,
				foil: true,
				change: expect.closeTo(-0.25),
				days: 28,
				source: 'cardtrader',
				date: '2026-10-29'
			}
		]);
		expect(out.date).toBe('2026-10-29');
		expect(out.rows).toBe((await rows()).length);
	});

	it('a non-English printing without cardmarket_id takes the product of the same set and number', async () => {
		const [pair] = await sqlOf()<{ other: string; product: number }[]>`
			SELECT o.id AS other, e.cardmarket_id AS product
			FROM printings o JOIN printings e
				ON e.set_code = o.set_code AND e.collector_number = o.collector_number
			WHERE o.lang <> 'en' AND o.cardmarket_id IS NULL AND e.cardmarket_id IS NOT NULL
			LIMIT 1`;
		expect(pair).toBeDefined();
		await cmHistory(pair.product, [
			['2026-09-20', 100, null],
			['2026-10-10', 130, null]
		]);
		await currentDates('2026-10-29', null, pair.product, pair.other);
		await computeTrends(sqlOf());
		expect((await rows()).filter((r) => r.printing_id === pair.other)).toMatchObject([
			{ foil: false, source: 'cardmarket', days: 30 }
		]);
	});

	it('the same trend as the card page', async () => {
		const p = await printingWithProduct();
		await cmHistory(p.product, [
			['2026-09-20', 100, 400],
			['2026-10-05', 0, 400],
			['2026-10-10', 90, 520]
		]);
		await ctHistory(p.id, false, [['2026-10-01', 95]]);
		await currentDates('2026-10-29', '2026-10-29', p.product, p.id);
		await computeTrends(sqlOf());

		const history = await getPriceHistory(seeded().ctx.db, { id: p.id, cardmarketId: p.product });
		for (const finish of ['normal', 'foil'] as const) {
			const expected = priceTrendOf(
				history.cardmarket[finish],
				history.cardtrader[finish],
				history.to!
			);
			const [row] = (await rows()).filter(
				(r) => r.printing_id === p.id && r.foil === (finish === 'foil')
			);
			expect(row.change).toBeCloseTo(expected!.change);
			expect(row.days).toBe(expected!.days);
			expect(row.source).toBe(expected!.source);
		}
	});

	it('a stable price (under ±10%) writes no row: the lists show nothing for it', async () => {
		const p = await printingWithProduct();
		await cmHistory(p.product, [
			['2026-09-20', 100, null],
			['2026-10-10', 105, null]
		]);
		await currentDates('2026-10-29', null, p.product, p.id);
		expect(await computeTrends(sqlOf())).toEqual({ rows: 0, date: '2026-10-29' });
	});

	it('history shorter than 7 days: no row', async () => {
		const p = await printingWithProduct();
		await cmHistory(p.product, [
			['2026-10-25', 100, null],
			['2026-10-28', 130, null]
		]);
		await currentDates('2026-10-29', null, p.product, p.id);
		expect(await computeTrends(sqlOf())).toEqual({ rows: 0, date: '2026-10-29' });
	});

	it('no current prices: nothing written', async () => {
		expect(await computeTrends(sqlOf())).toEqual({ rows: 0, date: null });
	});

	it('a second run replaces the rows', async () => {
		const p = await printingWithProduct();
		await cmHistory(p.product, [
			['2026-09-20', 100, null],
			['2026-10-10', 130, null]
		]);
		await currentDates('2026-10-29', null, p.product, p.id);
		await computeTrends(sqlOf());
		await sqlOf()`UPDATE cardmarket_price_history SET trend = 80 WHERE date = '2026-10-10'`;
		await computeTrends(sqlOf());
		const mine = (await rows()).filter((r) => r.printing_id === p.id);
		expect(mine).toHaveLength(1);
		expect(mine[0].change).toBeCloseTo(-0.2);
	});
});
