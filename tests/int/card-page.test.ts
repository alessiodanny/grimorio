import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadIndex } from '../../src/lib/server/index/build.ts';
import { runImport } from '../../src/lib/server/import/run-import.ts';
import { rulings } from '../../src/lib/server/db/schema.ts';
import { getCardByPrinting, getPrintingPrices } from '../../src/lib/server/pages/card.ts';
import { runPrices } from '../../src/lib/server/prices/run-prices.ts';
import {
	createFakeCardmarket,
	createFakeCardTrader,
	fakeCardmarketLow,
	fakeCardTraderMin
} from '../fixtures/fake-prices.ts';
import { createFakeSource } from '../fixtures/fake-source.ts';
import { withTestDb, type TestDbContext } from './setup';

let tmpDir: string;
beforeEach(async () => {
	tmpDir = await mkdtemp(join(tmpdir(), 'tapped-card-page-test-'));
});
afterEach(async () => {
	await rm(tmpDir, { recursive: true, force: true });
});

async function seed(ctx: TestDbContext) {
	const result = await runImport({
		db: ctx.db,
		sql: ctx.sql,
		source: createFakeSource(),
		tmpDir,
		today: '2026-10-26',
		retryBaseMs: 1
	});
	expect(result.status).toBe('succeeded');
	return loadIndex(ctx.db);
}

describe('getPrintingPrices', () => {
	const prices = (ctx: TestDbContext) =>
		runPrices({
			db: ctx.db,
			sql: ctx.sql,
			sources: { cardmarket: createFakeCardmarket(), cardtrader: createFakeCardTrader() },
			today: '2026-10-26'
		});

	it('reads Cardmarket by product and CardTrader for the language and for all of them', async () => {
		await withTestDb(async (ctx) => {
			const index = await seed(ctx);
			await prices(ctx);
			// mid 47 is printed in ko, ja and it; pick the Italian printing
			const detail = (await getCardByPrinting(ctx.db, index, 'mid', '47', 'it'))!;
			const result = await getPrintingPrices(ctx.db, detail.printing);

			expect(result.cardtrader).not.toBeNull();
			const blueprintId = result.cardtrader!.blueprintId;
			expect(result.cardtrader!.lang).toEqual({
				min: fakeCardTraderMin(blueprintId) / 100,
				minZero: blueprintId % 2 === 0 ? fakeCardTraderMin(blueprintId) / 100 : null,
				minFoil: (fakeCardTraderMin(blueprintId) + 200) / 100,
				minZeroFoil: blueprintId % 2 === 0 ? (fakeCardTraderMin(blueprintId) + 200) / 100 : null
			});
			expect(result.cardtrader!.anyLang.min).toBe(fakeCardTraderMin(blueprintId) / 100);
			expect(result.cardtrader!.date).toBe('2026-10-26');

			if (detail.printing.cardmarketId !== null) {
				expect(result.cardmarket!.low).toBe(fakeCardmarketLow(detail.printing.cardmarketId) / 100);
			} else {
				expect(result.cardmarket).toBeNull();
			}
		});
	});

	it('takes the Cardmarket product of the English printing for the other languages', async () => {
		await withTestDb(async (ctx) => {
			const index = await seed(ctx);
			await prices(ctx);
			const detail = (await getCardByPrinting(ctx.db, index, 'clb', '781', 'it'))!;
			expect(detail.printing.cardmarketId).toBe(661922);
			const result = await getPrintingPrices(ctx.db, detail.printing);
			expect(result.cardmarket!.low).toBe(fakeCardmarketLow(661922) / 100);
		});
	});

	it('hides an out-of-scale Cardmarket low, and keeps trend and average', async () => {
		await withTestDb(async (ctx) => {
			const index = await seed(ctx);
			const ajani = {
				low: 500000,
				trend: 0,
				avg30: null,
				lowFoil: 500000,
				trendFoil: 21220,
				avg30Foil: 21711
			};
			await runPrices({
				db: ctx.db,
				sql: ctx.sql,
				sources: {
					cardmarket: createFakeCardmarket({
						714707: ajani,
						688401: { lowFoil: 1400, trendFoil: 1200 }
					}),
					cardtrader: createFakeCardTrader()
				},
				today: '2026-10-26'
			});

			const sld = (await getCardByPrinting(ctx.db, index, 'sld', '722', 'en'))!;
			expect((await getPrintingPrices(ctx.db, sld.printing)).cardmarket).toEqual({
				low: null,
				trend: 0,
				avg30: null,
				lowFoil: null,
				trendFoil: 212.2,
				avg30Foil: 217.11,
				date: '2026-10-26'
			});
			const dmr = (await getCardByPrinting(ctx.db, index, 'dmr', '215', 'en'))!;
			expect((await getPrintingPrices(ctx.db, dmr.printing)).cardmarket).toMatchObject({
				low: fakeCardmarketLow(688401) / 100,
				lowFoil: 14
			});
		});
	});

	it('is empty for a printing without prices or before the first price job', async () => {
		await withTestDb(async (ctx) => {
			const index = await seed(ctx);
			const detail = (await getCardByPrinting(ctx.db, index, 'tle', '32', 'it'))!;
			expect(await getPrintingPrices(ctx.db, detail.printing)).toEqual({
				cardmarket: null,
				cardtrader: null
			});
		});
	});
});

describe('getCardByPrinting', () => {
	it('returns the Italian printing with its printed fields, artist, rarity and Scryfall link', async () => {
		await withTestDb(async (ctx) => {
			const index = await seed(ctx);
			const detail = (await getCardByPrinting(ctx.db, index, 'tle', '32', 'it'))!;
			expect(detail.name).toBe('Lightning Bolt');
			expect(detail.printing).toMatchObject({
				set: 'tle',
				cn: '32',
				lang: 'it',
				printedName: 'Fulmine',
				rarity: 'mythic',
				rarityRank: 3,
				artist: 'Viacom'
			});
			expect(detail.printing.scryfallUri).toMatch(
				/^https:\/\/scryfall\.com\/card\/tle\/32\/it\/fulmine/
			);
			expect(detail.printing.printedText).toEqual(expect.any(String));
			expect(detail.printings.length).toBeGreaterThan(1);
			const released = detail.printings.map((p) => p.released);
			expect(released).toEqual([...released].sort().reverse());
			expect(detail.rulings).toBeInstanceOf(Array);
		});
	});

	it('matches set and language case-insensitively but the collector number exactly', async () => {
		await withTestDb(async (ctx) => {
			const index = await seed(ctx);
			expect((await getCardByPrinting(ctx.db, index, 'TLE', '32', 'IT'))?.printing.id).toBe(
				(await getCardByPrinting(ctx.db, index, 'tle', '32', 'it'))?.printing.id
			);
			expect(await getCardByPrinting(ctx.db, index, 'tle', '032', 'it')).toBeNull();
		});
	});

	it('returns null for an unknown set, number or language', async () => {
		await withTestDb(async (ctx) => {
			const index = await seed(ctx);
			expect(await getCardByPrinting(ctx.db, index, 'zzz', '32', 'it')).toBeNull();
			expect(await getCardByPrinting(ctx.db, index, 'tle', '9999', 'it')).toBeNull();
			expect(await getCardByPrinting(ctx.db, index, 'tle', '32', 'de')).toBeNull();
			expect(await getCardByPrinting(ctx.db, index, 'tle', '32', 'en')).toBeNull();
		});
	});

	it('exposes both faces and the back image of a double-faced card, plus rulings', async () => {
		await withTestDb(async (ctx) => {
			const index = await seed(ctx);
			const detail = (await getCardByPrinting(ctx.db, index, 'inr', '60', 'en'))!;
			expect(detail.faces).toHaveLength(2);
			expect(detail.printing.image?.back).toEqual(expect.any(String));
			expect(detail.printing.printedName).toBeNull();

			await ctx.db.insert(rulings).values({
				oracleId: detail.oracleId,
				source: 'wotc',
				publishedAt: '2020-05-01',
				comment: 'a ruling'
			});
			const again = (await getCardByPrinting(ctx.db, index, 'inr', '60', 'en'))!;
			expect(again.rulings.map((r) => r.comment)).toContain('a ruling');
		});
	});
});
