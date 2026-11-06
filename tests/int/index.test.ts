import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq, getTableColumns } from 'drizzle-orm';
import { buildIndex, loadIndex, loadPriceRows } from '../../src/lib/server/index/build.ts';
import { runImport } from '../../src/lib/server/import/run-import.ts';
import { runPrices } from '../../src/lib/server/prices/run-prices.ts';
import {
	createFakeCardmarket,
	createFakeCardTrader,
	fakeCardmarketLow
} from '../fixtures/fake-prices.ts';
import { oracleCards, priceSnapshots, printings, sets } from '../../src/lib/server/db/schema.ts';
import { createFakeSource } from '../fixtures/fake-source.ts';
import { withTestDb, type TestDbContext } from './setup';

const TODAY = '2026-10-26';

let tmpDir: string;
beforeEach(async () => {
	tmpDir = await mkdtemp(join(tmpdir(), 'tapped-index-test-'));
});
afterEach(async () => {
	await rm(tmpDir, { recursive: true, force: true });
});

const importMini = (ctx: TestDbContext) =>
	runImport({
		db: ctx.db,
		sql: ctx.sql,
		source: createFakeSource(),
		tmpDir,
		today: TODAY,
		retryBaseMs: 1
	});

describe('loadIndex', () => {
	it('builds the index from the imported rows, ordered by name, with prices', async () => {
		await withTestDb(async (ctx) => {
			expect((await importMini(ctx)).status).toBe('succeeded');

			const index = await loadIndex(ctx.db);

			expect(index.cards).toHaveLength(50);
			expect(index.cards.reduce((n, c) => n + c.printings.length, 0)).toBe(393);
			expect(index.cards[0].name).toBe("Atraxa, Praetors' Voice");

			const bolt = index.cards.find((c) => c.name === 'Lightning Bolt')!;
			expect(index.byOracleId.get(bolt.oracleId)).toBe(bolt);
			expect(bolt.localized.map((l) => l.lang)).toEqual(expect.arrayContaining(['it', 'ja', 'ko']));
			expect(bolt.printings[bolt.preferred].lang).toBe('en');

			const prices = index.cards
				.flatMap((c) => c.printings)
				.filter((p) => p.eur !== null || p.usd !== null);
			expect(prices.length).toBeGreaterThan(0);
			expect(index.trigrams.similar('lightnin bolt', 5, 0.3)).toContain('Lightning Bolt');
		});
	});

	it('reads the current Cardmarket and CardTrader prices: same cm per product, ct per language', async () => {
		await withTestDb(async (ctx) => {
			expect((await importMini(ctx)).status).toBe('succeeded');
			const sources = { cardmarket: createFakeCardmarket(), cardtrader: createFakeCardTrader() };
			await runPrices({ db: ctx.db, sql: ctx.sql, sources, today: TODAY });

			const index = await loadIndex(ctx.db);
			const all = index.cards.flatMap((c) => c.printings);
			expect(all.filter((p) => p.cm !== null).length).toBeGreaterThan(0);
			expect(all.filter((p) => p.ct !== null).length).toBeGreaterThan(0);

			// Scryfall puts cardmarket_id on the English printing only: the other languages of the same
			// set and number take it from there (clb 781: id on en, none on it)
			const clb = index.cards
				.flatMap((c) => c.printings)
				.filter((p) => p.set === 'clb' && p.cn === '781');
			expect(clb.length).toBeGreaterThan(1);
			for (const p of clb) expect(p.cm, p.lang).toBe(fakeCardmarketLow(661922) / 100);

			const [row] = await ctx.sql<{ id: string; cardmarket_id: number }[]>`
				SELECT id::text, cardmarket_id FROM printings WHERE cardmarket_id IS NOT NULL LIMIT 1`;
			expect(all.find((p) => p.id === row.id)!.cm).toBe(fakeCardmarketLow(row.cardmarket_id) / 100);

			// mid 47 in Italian and Japanese: one blueprint, one ct each, from the current table
			const ct = await ctx.sql<{ printing_id: string; min: number }[]>`
				SELECT printing_id::text, min FROM cardtrader_prices_current c
				JOIN printings p ON p.id = c.printing_id
				WHERE p.set_code = 'mid' AND p.collector_number = '47' AND NOT c.foil`;
			for (const { printing_id, min } of ct) {
				expect(all.find((p) => p.id === printing_id)!.ct).toBe(min / 100);
			}

			// phase 4: the foil prices on their own (the fake price guide has no foil low)
			const foil = await ctx.sql<{ printing_id: string; min: number }[]>`
				SELECT printing_id::text, min FROM cardtrader_prices_current WHERE foil AND min IS NOT NULL LIMIT 5`;
			expect(foil.length).toBeGreaterThan(0);
			for (const { printing_id, min } of foil)
				expect(all.find((p) => p.id === printing_id)!.ctFoil).toBe(min / 100);
			expect(all.every((p) => p.cmFoil === null)).toBe(true);
			expect(all.some((p) => p.finishes.includes('foil'))).toBe(true);
		});
	});

	it('can be built for a few cards only (fase 10 §9: the new cards)', async () => {
		await withTestDb(async (ctx) => {
			expect((await importMini(ctx)).status).toBe('succeeded');
			const full = await loadIndex(ctx.db);
			const two = full.cards.slice(0, 2);
			const small = await loadIndex(ctx.db, { oracleIds: two.map((c) => c.oracleId) });
			expect(small.cards.map((c) => c.oracleId).sort()).toEqual(two.map((c) => c.oracleId).sort());
			for (const card of two)
				expect(
					small.byOracleId
						.get(card.oracleId)!
						.printings.map((p) => p.id)
						.sort()
				).toEqual(card.printings.map((p) => p.id).sort());
			expect((await loadIndex(ctx.db, { oracleIds: [] })).cards).toEqual([]);
			// and only their prices are read, never the whole price tables
			const mine = new Set(two.flatMap((c) => c.printings.map((p) => p.id)));
			const few = await loadPriceRows(
				ctx.db,
				two.map((c) => c.oracleId)
			);
			expect(few.flat().every((r) => mine.has(r.printingId))).toBe(true);
			expect((await loadPriceRows(ctx.db)).flat().some((r) => !mine.has(r.printingId))).toBe(true);
		});
	});

	it('carries the Cardmarket trend price: plain else foil, a zero trend is no price', async () => {
		await withTestDb(async (ctx) => {
			expect((await importMini(ctx)).status).toBe('succeeded');
			const [a, b, c] = await ctx.sql<{ id: string; product: number }[]>`
				SELECT id::text, cardmarket_id AS product FROM printings
				WHERE cardmarket_id IS NOT NULL ORDER BY id LIMIT 3`;
			await ctx.sql`
				INSERT INTO cardmarket_prices_current (id_product, low, trend, low_foil, trend_foil, date)
				VALUES (${a.product}, 100, 150, 300, 400, ${TODAY}),
					(${b.product}, 100, 0, 200, 300, ${TODAY}),
					(${c.product}, 100, NULL, NULL, NULL, ${TODAY})`;
			const all = (await loadIndex(ctx.db)).cards.flatMap((card) => card.printings);
			const of = (id: string) => all.find((p) => p.id === id)!;
			expect(of(a.id)).toMatchObject({ trendPrice: 1.5, trendPriceFoil: 4, cmProduct: a.product });
			expect(of(b.id)).toMatchObject({ trendPrice: 3, trendPriceFoil: 3 });
			expect(of(c.id)).toMatchObject({ trendPrice: null, trendPriceFoil: null });
			// fase 10 §8: the plain prices on their own, never the foil one in their place
			expect(of(a.id)).toMatchObject({ trendPriceNonfoil: 1.5 });
			expect(of(b.id)).toMatchObject({ trendPriceNonfoil: null });
			await ctx.sql`DELETE FROM cardtrader_prices_current WHERE printing_id = ${c.id}`;
			await ctx.sql`
				INSERT INTO cardtrader_prices_current (printing_id, foil, min, count, blueprint_id, date)
				VALUES (${c.id}, true, 2000, 1, 1, ${TODAY})`;
			const again = (await loadIndex(ctx.db)).cards.flatMap((card) => card.printings);
			expect(again.find((p) => p.id === c.id)).toMatchObject({
				ct: 20,
				ctFoil: 20,
				ctNonfoil: null
			});
			// a printing without current Cardmarket prices has no product here
			expect(all.find((p) => p.cmProduct === null)).toBeDefined();
		});
	});

	it('puts the price trends on the printings, of the same finish as cm', async () => {
		await withTestDb(async (ctx) => {
			expect((await importMini(ctx)).status).toBe('succeeded');
			const [plain, foilOnly] = await ctx.sql<{ id: string; product: number }[]>`
				SELECT id::text, cardmarket_id AS product FROM printings
				WHERE cardmarket_id IS NOT NULL ORDER BY id LIMIT 2`;
			await ctx.sql`
				INSERT INTO cardmarket_prices_current (id_product, low, trend, low_foil, trend_foil, date)
				VALUES (${plain.product}, 100, 100, NULL, NULL, ${TODAY}),
					(${foilOnly.product}, NULL, NULL, 200, 200, ${TODAY})`;
			await ctx.sql`
				INSERT INTO price_trends (printing_id, foil, change, days, source, date)
				VALUES (${plain.id}, false, 0.3, 30, 'cardmarket', ${TODAY}),
					(${plain.id}, true, -0.2, 20, 'cardtrader', ${TODAY}),
					(${foilOnly.id}, false, 0.5, 30, 'cardmarket', ${TODAY}),
					(${foilOnly.id}, true, -0.3, 30, 'cardmarket', ${TODAY})`;

			const all = (await loadIndex(ctx.db)).cards.flatMap((c) => c.printings);
			const a = all.find((p) => p.id === plain.id)!;
			expect(a.priceTrend).toEqual({
				direction: 'up',
				change: 0.3,
				days: 30,
				source: 'cardmarket'
			});
			expect(a.priceTrendFoil).toEqual({
				direction: 'down',
				change: expect.closeTo(-0.2),
				days: 20,
				source: 'cardtrader'
			});
			// cm is the foil low here, so its trend is the foil one
			const b = all.find((p) => p.id === foilOnly.id)!;
			expect(b.cm).toBe(2);
			expect(b.priceTrend).toMatchObject({ direction: 'down', change: expect.closeTo(-0.3) });
			expect(
				all.find((p) => p.id !== plain.id && p.id !== foilOnly.id && p.priceTrend !== null)
			).toBeUndefined();
		});
	});

	it('replaces an out-of-scale Cardmarket low with the trend, and keeps the normal ones', async () => {
		await withTestDb(async (ctx) => {
			expect((await importMini(ctx)).status).toBe('succeeded');
			const cardmarket = createFakeCardmarket({
				// like Ajani Goldmane SLD 745 on 2026-10-28: a foil-only product with a 5,000 € listing
				714707: {
					low: 500000,
					trend: 0,
					avg30: null,
					lowFoil: 500000,
					trendFoil: 21220,
					avg30Foil: 21711
				},
				// a plain listing 66 times the trend; the foil low is fine
				566657: { low: 20000, trend: 300, avg30: 320, lowFoil: 900, trendFoil: 800 },
				// a nonfoil-only printing with a phantom 1,000 € foil listing: judged by the plain trend
				910585: { low: 20, trend: 30, avg30: 25, lowFoil: 100000 },
				// normal: the lows stay, even above the trend
				688401: { low: 450, trend: 500, avg30: 520, lowFoil: 1400, trendFoil: 1200 }
			});
			const sources = { cardmarket, cardtrader: createFakeCardTrader() };
			await runPrices({ db: ctx.db, sql: ctx.sql, sources, today: TODAY });

			const all = (await loadIndex(ctx.db)).cards.flatMap((c) => c.printings);
			const at = (set: string, cn: string) => all.filter((p) => p.set === set && p.cn === cn);
			expect(at('sld', '722').length).toBeGreaterThan(0);
			for (const p of at('sld', '722')) expect([p.cm, p.cmFoil]).toEqual([212.2, 212.2]);
			expect(at('mh2', '290').length).toBeGreaterThan(0);
			for (const p of at('mh2', '290')) expect([p.cm, p.cmFoil]).toEqual([3, 9]);
			expect(at('fdc', '163').length).toBeGreaterThan(0);
			for (const p of at('fdc', '163')) expect([p.cm, p.cmFoil]).toEqual([0.2, 0.3]);
			expect(at('dmr', '215').length).toBeGreaterThan(0);
			for (const p of at('dmr', '215')) expect([p.cm, p.cmFoil]).toEqual([4.5, 14]);
		});
	});

	it('reads only the columns it needs, and builds the same index as the full rows', async () => {
		await withTestDb(async (ctx) => {
			await importMini(ctx);
			const index = await loadIndex(ctx.db);
			// riferimento: le righe intere (con `data`, tutte le dimensioni delle immagini, finiture, id esterni)
			const oracles = await ctx.db.select().from(oracleCards).orderBy(oracleCards.name);
			const rows = await ctx.db
				.select({ ...getTableColumns(printings), setType: sets.setType })
				.from(printings)
				.leftJoin(sets, eq(sets.code, printings.setCode));
			const prices = new Map(
				index.cards.flatMap((c) => c.printings).map((p) => [p.id, { eur: p.eur, usd: p.usd }])
			);
			const reference = buildIndex(oracles, rows, prices);
			expect(index.cards).toEqual(reference.cards);
			expect([...index.byPrinting.keys()].sort()).toEqual([...reference.byPrinting.keys()].sort());
			const withBack = index.cards.flatMap((c) => c.printings).find((p) => p.image?.back);
			expect(withBack?.image).toEqual({
				normal: expect.stringContaining('/normal/'),
				back: expect.stringContaining('/normal/')
			});
		});
	});

	it('reads prices only from the latest snapshot date', async () => {
		await withTestDb(async (ctx) => {
			await importMini(ctx);
			const [priced] = await ctx.sql<
				{ printing_id: string; eur: number | null; usd: number | null }[]
			>`
				SELECT printing_id, eur::float AS eur, usd::float AS usd FROM price_snapshots
				WHERE date = ${TODAY} AND (eur IS NOT NULL OR usd IS NOT NULL) LIMIT 1`;
			// an older snapshot with different values, and a newer one that only has a usd
			await ctx.db
				.insert(priceSnapshots)
				.values([{ printingId: priced.printing_id, date: '2026-10-25', eur: 999, usd: 999 }]);

			const find = async () => {
				const index = await loadIndex(ctx.db);
				return index.cards.flatMap((c) => c.printings).find((p) => p.id === priced.printing_id)!;
			};
			expect(await find()).toMatchObject({ eur: priced.eur, usd: priced.usd });

			await ctx.db.insert(priceSnapshots).values({
				printingId: priced.printing_id,
				date: '2026-10-27',
				eur: null,
				usd: 7.77
			});
			expect(await find()).toMatchObject({ eur: null, usd: 7.77 });
		});
	});

	it('takes the foil price, then the etched one, when a printing has no plain price (Scryfall)', async () => {
		await withTestDb(async (ctx) => {
			await importMini(ctx);
			const [a, b] = await ctx.sql<{ id: string }[]>`SELECT id FROM printings ORDER BY id LIMIT 2`;
			await ctx.sql`DELETE FROM price_snapshots WHERE printing_id IN (${a.id}, ${b.id})`;
			await ctx.db.insert(priceSnapshots).values([
				{ printingId: a.id, date: TODAY, eur: null, eurFoil: 91.5, usd: null, usdFoil: 96.76 },
				{ printingId: b.id, date: TODAY, usd: null, usdFoil: null, usdEtched: 12.5 }
			]);
			const index = await loadIndex(ctx.db);
			const byId = new Map(index.cards.flatMap((c) => c.printings).map((p) => [p.id, p]));
			expect(byId.get(a.id)).toMatchObject({ eur: 91.5, usd: 96.76 });
			expect(byId.get(b.id)).toMatchObject({ eur: null, usd: 12.5 });
		});
	});

	it('works with no price snapshots at all', async () => {
		await withTestDb(async (ctx) => {
			await importMini(ctx);
			await ctx.sql`DELETE FROM price_snapshots`;
			const index = await loadIndex(ctx.db);
			expect(index.cards).toHaveLength(50);
			expect(
				index.cards.flatMap((c) => c.printings).every((p) => p.eur === null && p.usd === null)
			).toBe(true);
		});
	});
});
