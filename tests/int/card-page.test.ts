import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadIndex } from '../../src/lib/server/index/build.ts';
import { runImport } from '../../src/lib/server/import/run-import.ts';
import { rulings } from '../../src/lib/server/db/schema.ts';
import { getCardByPrinting } from '../../src/lib/server/pages/card.ts';
import { createFakeSource } from '../fixtures/fake-source.ts';
import { withTestDb, type TestDbContext } from './setup';

let tmpDir: string;
beforeEach(async () => {
	tmpDir = await mkdtemp(join(tmpdir(), 'grimorio-card-page-test-'));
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
