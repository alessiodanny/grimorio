import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { asc } from 'drizzle-orm';
import postgres from 'postgres';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { importRuns } from '../../src/lib/server/db/schema.ts';
import { ensureMonthPartitions } from '../../src/lib/server/import/partitions.ts';
import { runImport } from '../../src/lib/server/import/run-import.ts';
import { runPrices, type PriceSources } from '../../src/lib/server/prices/run-prices.ts';
import {
	createFakeCardmarket,
	createFakeCardTrader,
	fakeCardTraderMin,
	ONLY_PLAYED
} from '../fixtures/fake-prices.ts';
import { createFakeSource } from '../fixtures/fake-source.ts';
import { withTestDb, type TestDbContext } from './setup';

const TODAY = '2026-10-27';

let tmpDir: string;
beforeEach(async () => {
	tmpDir = await mkdtemp(join(tmpdir(), 'tapped-prices-test-'));
});
afterEach(async () => {
	await rm(tmpDir, { recursive: true, force: true });
});

/** A database with the mini Scryfall data imported. */
async function withImported(fn: (ctx: TestDbContext) => Promise<void>) {
	await withTestDb(async (ctx) => {
		const result = await runImport({
			db: ctx.db,
			sql: ctx.sql,
			source: createFakeSource(),
			tmpDir,
			today: TODAY,
			retryBaseMs: 1
		});
		expect(result.status).toBe('succeeded');
		await fn(ctx);
	});
}

const both = (): PriceSources => ({
	cardmarket: createFakeCardmarket(),
	cardtrader: createFakeCardTrader()
});

const run = (ctx: TestDbContext, sources: PriceSources, extra: object = {}) =>
	runPrices({ db: ctx.db, sql: ctx.sql, sources, today: TODAY, ...extra });

const count = async (ctx: TestDbContext, table: string) =>
	(await ctx.sql.unsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM ${table}`))[0].n;

const priceRuns = async (ctx: TestDbContext) =>
	(await ctx.db.select().from(importRuns).orderBy(asc(importRuns.id)))
		.filter((r) => r.kind !== 'scryfall')
		.map((r) => ({ kind: r.kind, status: r.status }));

function fakeHealthcheck() {
	const urls: string[] = [];
	const fetchImpl = (async (url: string) => {
		urls.push(url);
		return new Response('ok');
	}) as typeof fetch;
	return { urls, fetchImpl, healthcheckUrl: 'https://hc.example/ping' };
}

describe('runPrices', () => {
	it('stores both sources, logs a run each, notifies once and pings the healthcheck', async () => {
		await withImported(async (ctx) => {
			const listener = postgres(ctx.url, { max: 1 });
			let notified = 0;
			await listener.listen('cards_updated', () => notified++);
			try {
				const hc = fakeHealthcheck();
				const result = await run(ctx, both(), hc);

				expect(result.cardmarket.status).toBe('succeeded');
				expect(result.cardtrader.status).toBe('succeeded');
				expect(await priceRuns(ctx)).toEqual([
					{ kind: 'cardmarket', status: 'succeeded' },
					{ kind: 'cardtrader', status: 'succeeded' }
				]);
				expect(await count(ctx, 'cardmarket_prices_current')).toBeGreaterThan(0);
				expect(await count(ctx, 'cardtrader_prices_current')).toBeGreaterThan(0);
				expect(hc.urls).toEqual(['https://hc.example/ping']);
				await new Promise((r) => setTimeout(r, 300));
				expect(notified).toBe(1);
			} finally {
				await listener.end();
			}
		});
	});

	it('puts each CardTrader language on its own printing, and no price for damaged-only offers', async () => {
		await withImported(async (ctx) => {
			await run(ctx, both());
			// clb 781 is printed in six languages: only damaged offers, so no price at all
			const played = await ctx.sql`
				SELECT count(*)::int AS n FROM cardtrader_prices_current c
				JOIN printings p ON p.id = c.printing_id
				WHERE p.set_code = ${ONLY_PLAYED.set} AND p.collector_number = ${ONLY_PLAYED.cn}`;
			expect(played[0].n).toBe(0);

			// mid 47 exists in ko, ja and it: three rows on three printings, same blueprint
			const rows = await ctx.sql<{ lang: string; min: number; blueprint_id: number }[]>`
				SELECT p.lang, c.min, c.blueprint_id FROM cardtrader_prices_current c
				JOIN printings p ON p.id = c.printing_id
				WHERE p.set_code = 'mid' AND p.collector_number = '47' AND NOT c.foil
				ORDER BY p.lang`;
			expect(rows.map((r) => r.lang)).toEqual(['it', 'ja', 'ko']);
			expect(new Set(rows.map((r) => r.blueprint_id)).size).toBe(1);
			expect(rows[0].min).toBe(fakeCardTraderMin(rows[0].blueprint_id));
		});
	});

	it('a failing source does not stop the other one, and the healthcheck hears about it', async () => {
		await withImported(async (ctx) => {
			await run(ctx, both());
			const before = await count(ctx, 'cardtrader_prices_current');

			const hc = fakeHealthcheck();
			const result = await run(
				ctx,
				{
					cardmarket: createFakeCardmarket(),
					cardtrader: createFakeCardTrader({ failAfterProductCalls: 0 })
				},
				hc
			);

			expect(result.cardmarket.status).toBe('succeeded');
			expect(result.cardtrader.status).toBe('failed');
			expect(await count(ctx, 'cardtrader_prices_current')).toBe(before);
			expect(hc.urls).toEqual(['https://hc.example/ping/fail']);
		});
	});

	it('fails CardTrader when the account is not in euro', async () => {
		await withImported(async (ctx) => {
			const result = await run(ctx, {
				cardmarket: createFakeCardmarket(),
				cardtrader: createFakeCardTrader({ currency: 'USD' })
			});
			expect(result.cardtrader.status).toBe('failed');
			expect(result.cardtrader.error).toMatch(/valuta/);
			expect(await count(ctx, 'cardtrader_prices_current')).toBe(0);
		});
	});

	it('skips CardTrader without a token', async () => {
		await withImported(async (ctx) => {
			const result = await run(ctx, { cardmarket: createFakeCardmarket() });
			expect(result.cardtrader).toMatchObject({ status: 'skipped' });
			expect(result.cardtrader.error).toMatch(/CARDTRADER_TOKEN/);
			expect(await priceRuns(ctx)).toEqual([
				{ kind: 'cardmarket', status: 'succeeded' },
				{ kind: 'cardtrader', status: 'skipped' }
			]);
		});
	});

	it('reads several CardTrader expansions at once, never more than the concurrency', async () => {
		await withImported(async (ctx) => {
			const fake = createFakeCardTrader();
			let inFlight = 0;
			let peak = 0;
			const products = fake.products.bind(fake);
			fake.products = async (...args) => {
				peak = Math.max(peak, ++inFlight);
				await new Promise((r) => setTimeout(r, 5));
				try {
					return await products(...args);
				} finally {
					inFlight--;
				}
			};
			const sequential = await count(ctx, 'cardtrader_prices_current');
			const result = await runPrices({
				db: ctx.db,
				sql: ctx.sql,
				sources: { cardtrader: fake },
				today: TODAY,
				cardtraderConcurrency: 3
			});
			expect(result.cardtrader.status).toBe('succeeded');
			expect(sequential).toBe(0);
			expect(peak).toBe(3);
			expect(await count(ctx, 'cardtrader_prices_current')).toBe(result.cardtrader.counts!.rows);
		});
	});

	it('compacts the history older than 12 months', async () => {
		await withImported(async (ctx) => {
			await ensureMonthPartitions(ctx.sql, '2025-09-01');
			await ctx.sql`INSERT INTO price_snapshots (printing_id, date, eur)
				VALUES ('00000000-0000-4000-8000-000000000001', '2025-09-02', 1)`; // a Tuesday
			await run(ctx, both());
			const old = await ctx.sql`SELECT 1 FROM price_snapshots WHERE date = '2025-09-02'`;
			expect(old).toHaveLength(0);
		});
	});

	it('deletes the expired sessions and keeps the valid ones', async () => {
		await withImported(async (ctx) => {
			const [{ id }] = await ctx.sql<{ id: string }[]>`
				INSERT INTO users (display_name) VALUES ('Jace') RETURNING id`;
			await ctx.sql`
				INSERT INTO sessions (id, user_id, expires_at) VALUES
					('expired', ${id}, now() - interval '1 day'),
					('valid', ${id}, now() + interval '10 days')`;
			await run(ctx, both());
			const left = await ctx.sql<{ id: string }[]>`SELECT id FROM sessions`;
			expect(left.map((s) => s.id)).toEqual(['valid']);
		});
	});

	it('skips everything while another price job holds the lock', async () => {
		await withImported(async (ctx) => {
			const other = postgres(ctx.url, { max: 1 });
			try {
				await other`SELECT pg_advisory_lock(7364202)`;
				const hc = fakeHealthcheck();
				const result = await run(ctx, both(), hc);
				expect(result.cardmarket.status).toBe('skipped');
				expect(result.cardtrader.status).toBe('skipped');
				expect(await count(ctx, 'cardmarket_prices_current')).toBe(0);
				expect(hc.urls).toEqual([]);
			} finally {
				await other.end();
			}
		});
	});
});
