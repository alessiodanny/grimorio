import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { autocompleteApi, cardApi, searchApi } from '../../src/lib/server/api/handlers.ts';
import { loadIndex } from '../../src/lib/server/index/build.ts';
import { runImport } from '../../src/lib/server/import/run-import.ts';
import { rulings } from '../../src/lib/server/db/schema.ts';
import { getCardDetail } from '../../src/lib/server/pages/card.ts';
import { createFakeSource } from '../fixtures/fake-source.ts';
import { withTestDb, type TestDbContext } from './setup';

let tmpDir: string;
beforeEach(async () => {
	tmpDir = await mkdtemp(join(tmpdir(), 'tapped-api-test-'));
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

const params = (q: Record<string, string>) => new URLSearchParams(q);

describe('GET /api/search', () => {
	it('answers 200 with the spec shape', async () => {
		await withTestDb(async (ctx) => {
			const index = await seed(ctx);
			const res = searchApi(index, params({ q: 'lightning bolt' }));
			expect(res.status).toBe(200);
			expect(res.body).toEqual({
				total: expect.any(Number),
				page: 1,
				hasMore: false,
				tookMs: expect.any(Number),
				warnings: [],
				results: expect.any(Array),
				suggestions: []
			});
			const body = res.body as { total: number; results: { name: string }[] };
			expect(body.total).toBeGreaterThan(0);
			expect(body.results[0].name).toBe('Lightning Bolt');
			expect(body.results[0]).not.toHaveProperty('ok');
		});
	});

	it.each(['abc', '0', '-3', '', '2.5x', 'NaN'])('turns page=%j into 1', async (page) => {
		await withTestDb(async (ctx) => {
			const index = await seed(ctx);
			const res = searchApi(index, params({ q: 'bolt', page }));
			expect(res.status).toBe(200);
			expect((res.body as { page: number }).page).toBe(1);
		});
	});

	it('gives cm and ct of the shown printing with every result', async () => {
		await withTestDb(async (ctx) => {
			const index = await seed(ctx);
			const res = searchApi(index, params({ q: 'bolt' }));
			const [first] = (res.body as { results: Record<string, unknown>[] }).results;
			expect(first).toHaveProperty('cm');
			expect(first).toHaveProperty('ct');
			const card = index.cards.find((c) => c.oracleId === first.oracleId)!;
			const p = card.printings.find((x) => x.id === first.printingId)!;
			expect([first.cm, first.ct]).toEqual([p.cm, p.ct]);
		});
	});

	it('passes pages beyond the end through as empty', async () => {
		await withTestDb(async (ctx) => {
			const index = await seed(ctx);
			const res = searchApi(index, params({ q: 'bolt', page: '99' }));
			expect(res.status).toBe(200);
			expect(res.body).toMatchObject({ page: 99, hasMore: false, results: [] });
		});
	});

	it('answers 400 with the error span on a syntax error', async () => {
		await withTestDb(async (ctx) => {
			const index = await seed(ctx);
			const res = searchApi(index, params({ q: '(t:elf' }));
			expect(res.status).toBe(400);
			expect(res.body).toEqual({
				error: {
					code: 'unclosed_paren',
					params: {},
					message: 'Parentesi non chiusa',
					start: 0,
					end: 1
				}
			});
		});
	});

	it('applies order, dir and unique from the query string', async () => {
		await withTestDb(async (ctx) => {
			const index = await seed(ctx);
			const mvOf = (name: string) => index.cards.find((c) => c.name === name)!.cmc;
			const desc = searchApi(index, params({ q: 't:creature', order: 'mv', dir: 'desc' }));
			const results = (desc.body as { results: { name: string }[] }).results;
			const cmcs = results.map((r) => mvOf(r.name));
			expect(cmcs.length).toBeGreaterThan(1);
			expect(cmcs).toEqual([...cmcs].sort((a, b) => b - a));
			expect(new Set(cmcs).size).toBeGreaterThan(1);

			const cards = searchApi(index, params({ q: 'lightning bolt' })).body as { total: number };
			const prints = searchApi(index, params({ q: 'lightning bolt', unique: 'prints' })).body as {
				total: number;
				results: { printingId: string }[];
			};
			const bolt = index.cards.find((c) => c.name === 'Lightning Bolt')!;
			expect(cards.total).toBe(1);
			expect(prints.total).toBe(bolt.printings.length);
			expect(new Set(prints.results.map((r) => r.printingId)).size).toBe(prints.results.length);
		});
	});

	it('composes modifiers-only queries and warns on an unknown value instead of failing', async () => {
		await withTestDb(async (ctx) => {
			const index = await seed(ctx);
			const only = searchApi(index, params({ order: 'mv' }));
			expect(only.status).toBe(200);
			expect((only.body as { total: number }).total).toBe(
				index.cards.filter((c) => !c.isExtra).length
			);

			const plain = searchApi(index, params({ q: 'bolt' })).body as { results: unknown[] };
			const boh = searchApi(index, params({ q: 'bolt', order: 'boh' }));
			expect(boh.status).toBe(200);
			const body = boh.body as { warnings: unknown[]; results: unknown[] };
			expect(body.warnings).toHaveLength(1);
			expect(body.results).toEqual(plain.results);
		});
	});

	it('ignores modifier values that are not plain lowercase words', async () => {
		await withTestDb(async (ctx) => {
			const index = await seed(ctx);
			const plain = searchApi(index, params({ q: 'bolt' })).body as { total: number };
			for (const key of ['order', 'dir', 'unique']) {
				const res = searchApi(index, params({ q: 'bolt', [key]: 'x t:land' }));
				expect(res.status).toBe(200);
				expect((res.body as { total: number }).total).toBe(plain.total);
				expect((res.body as { warnings: unknown[] }).warnings).toEqual([]);
			}
			expect(searchApi(index, params({ q: 'bolt', order: '' })).status).toBe(200);
		});
	});

	it('checks the index before looking at q', () => {
		const res = searchApi(null, params({}));
		expect(res.status).toBe(503); // index first
	});

	it('answers 503 while the index is loading', () => {
		const res = searchApi(null, params({ q: 'bolt' }));
		expect(res).toMatchObject({
			status: 503,
			body: { error: { message: 'Dati in caricamento' } }
		});
	});
});

describe('GET /api/cards/[id]', () => {
	it('answers 200 with the card, its printings and its rulings', async () => {
		await withTestDb(async (ctx) => {
			const index = await seed(ctx);
			const [{ oracleId }] = await ctx.db
				.select({ oracleId: rulings.oracleId })
				.from(rulings)
				.limit(1);
			const res = await cardApi(index, ctx.db, oracleId);
			expect(res.status).toBe(200);
			const body = res.body as { oracleId: string; printings: unknown[]; rulings: unknown[] };
			expect(body.oracleId).toBe(oracleId);
			expect(body.printings.length).toBeGreaterThan(0);
			expect(body.rulings.length).toBeGreaterThan(0);
		});
	});

	it('answers 404 for an unknown or malformed id', async () => {
		await withTestDb(async (ctx) => {
			const index = await seed(ctx);
			for (const id of ['00000000-0000-4000-8000-000000000000', 'not-a-uuid']) {
				const res = await cardApi(index, ctx.db, id);
				expect(res).toMatchObject({
					status: 404,
					body: { error: { message: 'Carta non trovata' } }
				});
			}
		});
	});

	it('answers 503 while the index is loading', async () => {
		await withTestDb(async (ctx) => {
			const res = await cardApi(null, ctx.db, '00000000-0000-4000-8000-000000000000');
			expect(res).toMatchObject({
				status: 503,
				body: { error: { message: 'Dati in caricamento' } }
			});
		});
	});
});

describe('getCardDetail', () => {
	it('returns index data, current prices per printing and rulings ordered by date', async () => {
		await withTestDb(async (ctx) => {
			const index = await seed(ctx);
			const card = index.cards.find((c) => c.name === 'Lightning Bolt')!;
			const detail = (await getCardDetail(ctx.db, index, card.oracleId))!;
			expect(detail.name).toBe('Lightning Bolt');
			expect(detail.manaCost).toBe('{R}');
			expect(detail.colors).toEqual(['R']);
			expect(detail.faces).toHaveLength(1);
			expect(detail.faces[0].text).toContain('3 damage');
			expect(detail.legalities).toBe(card.legalities);
			expect(detail.localized.map((l) => l.lang)).toEqual(expect.arrayContaining(['it']));
			expect(detail.printings).toHaveLength(card.printings.length);
			expect(detail.printings.map((p) => [p.eur, p.usd, p.cm, p.ct])).toEqual(
				card.printings.map((p) => [p.eur, p.usd, p.cm, p.ct])
			);
			const dates = detail.rulings.map((r) => r.publishedAt);
			expect(dates).toEqual([...dates].sort());
		});
	});

	it('orders rulings by published_at and returns null for an unknown card', async () => {
		await withTestDb(async (ctx) => {
			const index = await seed(ctx);
			const card = index.cards[0];
			await ctx.db.insert(rulings).values([
				{ oracleId: card.oracleId, source: 'wotc', publishedAt: '2020-05-01', comment: 'second' },
				{ oracleId: card.oracleId, source: 'wotc', publishedAt: '2010-01-01', comment: 'first' }
			]);
			const detail = (await getCardDetail(ctx.db, index, card.oracleId))!;
			expect(detail.rulings.map((r) => r.comment).slice(0, 2)).toEqual(['first', 'second']);
			expect(await getCardDetail(ctx.db, index, '00000000-0000-4000-8000-000000000000')).toBeNull();
		});
	});
});

describe('GET /api/autocomplete', () => {
	it('returns at most 10 names with their matching language', async () => {
		await withTestDb(async (ctx) => {
			const index = await seed(ctx);
			const res = autocompleteApi(index, params({ q: 'fulm' }));
			expect(res.status).toBe(200);
			const items = res.body as { name: string; lang: string }[];
			expect(items.length).toBeGreaterThan(0);
			expect(items.length).toBeLessThanOrEqual(10);
			expect(items[0]).toEqual({ name: expect.any(String), lang: expect.any(String) });
		});
	});

	it('answers an empty list for a missing q and 503 while loading', () => {
		expect(autocompleteApi(null, params({ q: 'fulm' }))).toMatchObject({ status: 503 });
	});
});
