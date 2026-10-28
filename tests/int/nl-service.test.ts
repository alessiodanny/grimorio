import { asc } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { nlCache, nlRequests } from '../../src/lib/server/db/schema.ts';
import type { NlConfig } from '../../src/lib/server/nl/config.ts';
import { purgeNl } from '../../src/lib/server/nl/retention.ts';
import { createNlService } from '../../src/lib/server/nl/service.ts';
import { createRateLimiter } from '../../src/lib/server/rate-limit.ts';
import { createFakeTranslator } from '../fixtures/fake-translator.ts';
import { buildMiniIndex } from '../unit/search/mini-index.ts';
import { withTestDb, type TestDbContext } from './setup';

const config: NlConfig = {
	apiKey: 'sk-test',
	model: 'claude-haiku-5-5',
	effort: 'low',
	perHour: 10,
	dailyBudgetUsd: 1
};
const NOW = new Date('2026-10-28T12:00:00Z');
const index = buildMiniIndex();

function service(ctx: TestDbContext, over: Partial<Parameters<typeof createNlService>[0]> = {}) {
	const translator = createFakeTranslator();
	return {
		translator,
		nl: createNlService({
			db: ctx.db,
			config,
			translator,
			limiter: createRateLimiter({ limit: config.perHour, windowMs: 3_600_000 }),
			index: () => index,
			now: () => NOW,
			...over
		})
	};
}

const log = (ctx: TestDbContext) => ctx.db.select().from(nlRequests).orderBy(asc(nlRequests.id));

describe('nl service', () => {
	it('translates, validates, caches and logs a phrase', async () => {
		await withTestDb(async (ctx) => {
			const { nl, translator } = service(ctx);
			const result = await nl.translate('Creature  rosse economiche', 'it', '1.2.3.4');
			expect(result).toEqual({
				status: 'ok',
				query: 't:creature c:r mv<=2',
				explanation: 'Creature rosse con valore di mana fino a 2.',
				cached: false
			});
			expect(translator.calls).toHaveLength(1);

			const [row] = await log(ctx);
			expect(row).toMatchObject({
				text: 'Creature  rosse economiche',
				locale: 'it',
				status: 'ok',
				query: 't:creature c:r mv<=2',
				cached: false,
				model: 'claude-haiku-5-5',
				attempts: 1,
				costUsd: 0
			});
			expect(row.resultCount).toBeGreaterThan(0);
			expect(row.promptVersion).toMatch(/^[0-9a-f]{12}$/);
			// nothing about the visitor
			expect(Object.keys(row).some((k) => /ip|addr/i.test(k))).toBe(false);
			expect(JSON.stringify(row)).not.toContain('1.2.3.4');
		});
	});

	it('answers the same phrase from the cache, without calling Claude or the rate limit', async () => {
		await withTestDb(async (ctx) => {
			const limiter = createRateLimiter({ limit: 1, windowMs: 3_600_000 });
			const { nl, translator } = service(ctx, { limiter });
			await nl.translate('creature rosse economiche', 'it', 'ip');
			const again = await nl.translate('CREATURE ROSSE ECONOMICHE', 'it', 'ip');
			expect(again).toMatchObject({ status: 'ok', cached: true });
			expect(translator.calls).toHaveLength(1);
			const rows = await log(ctx);
			expect(rows.map((r) => [r.cached, r.attempts])).toEqual([
				[false, 1],
				[true, 0]
			]);
			// another locale is another cache entry
			expect((await nl.translate('creature rosse economiche', 'en', 'ip')).status).toBe('limited');
		});
	});

	it('returns unsupported phrases without a query', async () => {
		await withTestDb(async (ctx) => {
			const { nl } = service(ctx);
			expect(await nl.translate('le carte più forti', 'it', 'ip')).toEqual({
				status: 'unsupported',
				explanation: 'È un giudizio sulla forza delle carte, non una ricerca.',
				cached: false
			});
		});
	});

	it('retries once with the parser error, then gives up as invalid', async () => {
		await withTestDb(async (ctx) => {
			const fixed = createFakeTranslator(undefined, {
				retry: { 'elfi rotti': { status: 'ok', query: 't:elf c:g', explanation: 'Elfi verdi.' } }
			});
			const { nl } = service(ctx, { translator: fixed });
			expect(await nl.translate('elfi rotti', 'it', 'ip')).toMatchObject({
				status: 'ok',
				query: 't:elf c:g'
			});
			expect(fixed.calls[1].previous).toMatchObject({ query: 't:elf pwr>3' });
			expect(fixed.calls[1].previous!.error).toMatch(/pwr/);

			const broken = createFakeTranslator();
			const { nl: nl2 } = service(ctx, { translator: broken });
			const result = await nl2.translate('elfi rotti', 'en', 'ip');
			expect(result).toMatchObject({ status: 'invalid', query: 't:elf pwr>3' });
			expect(broken.calls).toHaveLength(2);
			const last = (await log(ctx)).at(-1)!;
			expect(last).toMatchObject({ status: 'invalid', attempts: 2 });
		});
	});

	it('limits new translations per IP', async () => {
		await withTestDb(async (ctx) => {
			const limiter = createRateLimiter({ limit: 2, windowMs: 3_600_000 });
			const { nl } = service(ctx, { limiter });
			await nl.translate('red dragons', 'en', 'a');
			await nl.translate('le carte più forti', 'it', 'a');
			const third = await nl.translate('qualcosa di nuovo', 'it', 'a');
			expect(third.status).toBe('limited');
			expect(third.retryAfterS).toBeGreaterThan(0);
			expect((await nl.translate('qualcosa di nuovo', 'it', 'b')).status).not.toBe('limited');
		});
	});

	it('stops at the daily budget, counting only today (UTC)', async () => {
		await withTestDb(async (ctx) => {
			const row = (createdAt: Date, costUsd: number) => ({
				createdAt,
				text: 'x',
				locale: 'it',
				status: 'ok' as const,
				cached: false,
				costUsd
			});
			await ctx.db
				.insert(nlRequests)
				.values([
					row(new Date('2026-10-27T23:59:00Z'), 5),
					row(new Date('2026-10-28T00:10:00Z'), 0.6)
				]);
			const { nl } = service(ctx);
			expect((await nl.translate('red dragons', 'en', 'ip')).status).toBe('ok');

			await ctx.db.insert(nlRequests).values(row(new Date('2026-10-28T08:00:00Z'), 0.4));
			expect((await nl.translate('le carte più forti', 'it', 'ip')).status).toBe('budget');
		});
	});

	it('is disabled without a configuration, and logs translator failures as errors', async () => {
		await withTestDb(async (ctx) => {
			const { nl } = service(ctx, { config: null, translator: null });
			expect(await nl.translate('red dragons', 'en', 'ip')).toEqual({ status: 'disabled' });
			expect(await log(ctx)).toEqual([]);

			const { nl: failing } = service(ctx, {
				translator: createFakeTranslator(undefined, { fail: true })
			});
			expect(await failing.translate('red dragons', 'en', 'ip')).toEqual({ status: 'error' });
			expect((await log(ctx)).map((r) => r.status)).toEqual(['error']);
		});
	});

	it('gives the explanation of a cached phrase to the results page', async () => {
		await withTestDb(async (ctx) => {
			const { nl } = service(ctx);
			expect(await nl.explanationFor('red dragons', 'en')).toBeNull();
			await nl.translate('red dragons', 'en', 'ip');
			expect(await nl.explanationFor('Red Dragons', 'en')).toEqual({
				query: 't:dragon c:r',
				explanation: 'Red dragons.'
			});
		});
	});
});

describe('purgeNl', () => {
	it('keeps 180 days of log and 7 days of cache', async () => {
		await withTestDb(async (ctx) => {
			const day = (n: number) => new Date(NOW.getTime() - n * 86_400_000);
			const request = (createdAt: Date) => ({
				createdAt,
				text: 'x',
				locale: 'it',
				status: 'ok' as const,
				cached: false
			});
			await ctx.db.insert(nlRequests).values([request(day(181)), request(day(179))]);
			const entry = (normalizedText: string, createdAt: Date) => ({
				normalizedText,
				locale: 'it',
				model: 'claude-haiku-5-5',
				promptVersion: 'v',
				status: 'ok' as const,
				query: 'q',
				explanation: 'e',
				createdAt
			});
			await ctx.db.insert(nlCache).values([entry('old', day(8)), entry('new', day(6))]);

			expect(await purgeNl(ctx.sql, NOW)).toEqual({ requests: 1, cache: 1 });
			expect(await log(ctx)).toHaveLength(1);
			expect((await ctx.db.select().from(nlCache)).map((r) => r.normalizedText)).toEqual(['new']);
		});
	});
});
