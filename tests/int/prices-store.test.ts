import { describe, expect, it } from 'vitest';
import type { CardmarketPrice } from '../../src/lib/server/prices/cardmarket.ts';
import type { CtBlueprint } from '../../src/lib/server/prices/cardtrader-client.ts';
import type { CtMinimum } from '../../src/lib/server/prices/cardtrader.ts';
import {
	SanityError,
	storeCardmarket,
	storeCardTrader
} from '../../src/lib/server/prices/store.ts';
import { withTestDb, type TestDbContext } from './setup';

const DAY1 = '2026-10-27';
const DAY2 = '2026-10-28';

const cm = (idProduct: number, low: number | null, over: Partial<CardmarketPrice> = {}) => ({
	idProduct,
	low,
	trend: 100,
	avg30: 90,
	lowFoil: null,
	trendFoil: null,
	avg30Foil: null,
	...over
});

const history = (ctx: TestDbContext) =>
	ctx.sql<{ id_product: number; low: number | null; trend: number | null; date: string }[]>`
		SELECT id_product, low, trend, date::text FROM cardmarket_price_history ORDER BY date, id_product`;
const current = (ctx: TestDbContext) =>
	ctx.sql<{ id_product: number; low: number | null; date: string }[]>`
		SELECT id_product, low, date::text FROM cardmarket_prices_current ORDER BY id_product`;

describe('storeCardmarket', () => {
	it('first run: current prices and history are the same, no sanity check', async () => {
		await withTestDb(async (ctx) => {
			const result = await storeCardmarket(ctx.sql, [cm(1, 10), cm(2, 20)], DAY1);
			expect(result).toEqual({ rows: 2, historyRows: 2, previousRows: 0 });
			expect(await current(ctx)).toEqual([
				{ id_product: 1, low: 10, date: DAY1 },
				{ id_product: 2, low: 20, date: DAY1 }
			]);
			expect((await history(ctx)).map((r) => r.id_product)).toEqual([1, 2]);
		});
	});

	it('next day: only the changed and the vanished prices enter the history', async () => {
		await withTestDb(async (ctx) => {
			await storeCardmarket(ctx.sql, [cm(1, 10), cm(2, 20), cm(3, 30)], DAY1);
			// 1 changes, 2 stays the same, 3 disappears, 4 is new
			const result = await storeCardmarket(ctx.sql, [cm(1, 11), cm(2, 20), cm(4, 40)], DAY2);

			expect(result).toEqual({ rows: 3, historyRows: 3, previousRows: 3 });
			expect(await current(ctx)).toEqual([
				{ id_product: 1, low: 11, date: DAY2 },
				{ id_product: 2, low: 20, date: DAY2 },
				{ id_product: 4, low: 40, date: DAY2 }
			]);
			expect((await history(ctx)).filter((r) => r.date === DAY2)).toEqual([
				{ id_product: 1, low: 11, trend: 100, date: DAY2 },
				{ id_product: 3, low: null, trend: null, date: DAY2 },
				{ id_product: 4, low: 40, trend: 100, date: DAY2 }
			]);
		});
	});

	it('running twice on the same day adds nothing; a same-day change replaces the day row', async () => {
		await withTestDb(async (ctx) => {
			await storeCardmarket(ctx.sql, [cm(1, 10), cm(2, 20)], DAY1);
			await storeCardmarket(ctx.sql, [cm(1, 10), cm(2, 20)], DAY1);
			expect(await history(ctx)).toHaveLength(2);

			await storeCardmarket(ctx.sql, [cm(1, 12), cm(2, 20)], DAY1);
			expect(await history(ctx)).toEqual([
				{ id_product: 1, low: 12, trend: 100, date: DAY1 },
				{ id_product: 2, low: 20, trend: 100, date: DAY1 }
			]);
		});
	});

	it('fails the sanity check under 70% of the previous rows, touching nothing', async () => {
		await withTestDb(async (ctx) => {
			const day1 = Array.from({ length: 100 }, (_, i) => cm(i + 1, 10));
			await storeCardmarket(ctx.sql, day1, DAY1);

			await expect(storeCardmarket(ctx.sql, day1.slice(0, 60), DAY2)).rejects.toBeInstanceOf(
				SanityError
			);
			expect(await current(ctx)).toHaveLength(100);
			expect((await history(ctx)).some((r) => r.date === DAY2)).toBe(false);

			// 70% is enough
			await expect(storeCardmarket(ctx.sql, day1.slice(0, 70), DAY2)).resolves.toMatchObject({
				rows: 70
			});
		});
	});
});

const P1 = '00000000-0000-4000-8000-000000000001';
const P2 = '00000000-0000-4000-8000-000000000002';
const P3 = '00000000-0000-4000-8000-000000000003';
const P4 = '00000000-0000-4000-8000-000000000004';

const ct = (printingId: string, min: number | null, over: Partial<CtMinimum> = {}) => ({
	blueprintId: 10,
	lang: 'en',
	foil: false,
	min,
	minZero: null,
	count: min === null ? 0 : 1,
	printingId,
	...over
});

const blueprint: CtBlueprint = {
	id: 10,
	expansionId: 1,
	name: 'Lightning Bolt',
	version: null,
	scryfallId: P1,
	cardMarketIds: [123]
};

describe('storeCardTrader', () => {
	it('keys by printing and foil, skips minima without a price, rewrites the blueprints', async () => {
		await withTestDb(async (ctx) => {
			const result = await storeCardTrader(
				ctx.sql,
				[ct(P1, 100), ct(P1, 250, { foil: true }), ct(P2, null), ct(P3, 300), ct(P4, 400)],
				[blueprint],
				DAY1
			);
			expect(result).toEqual({ rows: 4, historyRows: 4, previousRows: 0 });
			const rows = await ctx.sql`
				SELECT printing_id::text, foil, min, blueprint_id FROM cardtrader_prices_current
				WHERE printing_id = ${P1} ORDER BY foil`;
			expect(rows).toEqual([
				{ printing_id: P1, foil: false, min: 100, blueprint_id: 10 },
				{ printing_id: P1, foil: true, min: 250, blueprint_id: 10 }
			]);

			await storeCardTrader(
				ctx.sql,
				[ct(P1, 100), ct(P3, 300), ct(P4, 400)],
				[{ ...blueprint, name: 'Lightning Bolt (renamed)' }],
				DAY2
			);
			const blueprints = await ctx.sql`SELECT id, name, card_market_ids FROM cardtrader_blueprints`;
			expect(blueprints).toEqual([
				{ id: 10, name: 'Lightning Bolt (renamed)', card_market_ids: [123] }
			]);
			// the foil price vanished: an empty row in the history, kept with its blueprint
			const vanished = await ctx.sql`
				SELECT min, count, blueprint_id FROM cardtrader_price_history WHERE date = ${DAY2}`;
			expect(vanished).toEqual([{ min: null, count: 0, blueprint_id: 10 }]);
		});
	});
});
