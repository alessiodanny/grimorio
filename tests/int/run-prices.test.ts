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
	FAKE_SHIPPING,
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

	it('computes the price trends before notifying the app', async () => {
		await withImported(async (ctx) => {
			const events: string[] = [];
			const listener = postgres(ctx.url, { max: 1 });
			await listener.listen('cards_updated', () => events.push('notify'));
			try {
				await run(ctx, both(), {
					trends: async () => {
						events.push('trends');
						return { rows: 0, date: TODAY };
					}
				});
				await new Promise((r) => setTimeout(r, 300));
				expect(events).toEqual(['trends', 'notify']);
			} finally {
				await listener.end();
			}
		});
	});

	it('a failure of the trends is logged, the job and the notification go on', async () => {
		await withImported(async (ctx) => {
			let notified = 0;
			const listener = postgres(ctx.url, { max: 1 });
			await listener.listen('cards_updated', () => notified++);
			try {
				const result = await run(ctx, both(), {
					trends: async () => {
						throw new Error('boom');
					}
				});
				expect(result.cardmarket.status).toBe('succeeded');
				expect(result.cardtrader.status).toBe('succeeded');
				await new Promise((r) => setTimeout(r, 300));
				expect(notified).toBe(1);
			} finally {
				await listener.end();
			}
		});
	});

	it('saves the collection values after the trends, and survives their failure', async () => {
		await withImported(async (ctx) => {
			const events: string[] = [];
			const result = await run(ctx, both(), {
				trends: async () => {
					events.push('trends');
					return { rows: 0, date: TODAY };
				},
				collectionValues: async (_sql: unknown, today: string) => {
					events.push(`values ${today}`);
					throw new Error('boom');
				}
			});
			expect(events).toEqual(['trends', `values ${TODAY}`]);
			expect(result.cardmarket.status).toBe('succeeded');
		});
	});

	it('does not save the collection values when Cardmarket failed', async () => {
		await withImported(async (ctx) => {
			let called = false;
			await run(
				ctx,
				{ ...both(), cardmarket: async () => Promise.reject(new Error('down')) },
				{
					collectionValues: async () => {
						called = true;
						return { users: 0, date: null };
					}
				}
			);
			expect(called).toBe(false);
		});
	});

	it('checks the wishlist after CardTrader, and survives its failure', async () => {
		await withImported(async (ctx) => {
			const events: string[] = [];
			const result = await run(ctx, both(), {
				wishlist: async (_sql: unknown, today: string) => {
					events.push(`wishlist ${today}`);
					throw new Error('boom');
				}
			});
			expect(events).toEqual([`wishlist ${TODAY}`]);
			expect(result.cardtrader.status).toBe('succeeded');
		});
	});

	it('does not check the wishlist when CardTrader failed', async () => {
		await withImported(async (ctx) => {
			let called = false;
			await run(
				ctx,
				{ ...both(), cardtrader: createFakeCardTrader({ failAfterProductCalls: 0 }) },
				{
					wishlist: async () => {
						called = true;
						return { checked: 0, fired: 0, date: null };
					}
				}
			);
			expect(called).toBe(false);
		});
	});

	it('checks the saved searches even when the price sources failed, and survives its failure', async () => {
		await withImported(async (ctx) => {
			const events: string[] = [];
			const result = await run(
				ctx,
				{
					cardmarket: async () => Promise.reject(new Error('down')),
					cardtrader: createFakeCardTrader({ failAfterProductCalls: 0 })
				},
				{
					savedSearches: async (_db: unknown, _sql: unknown, today: string) => {
						events.push(`searches ${today}`);
						throw new Error('boom');
					}
				}
			);
			expect(events).toEqual([`searches ${TODAY}`]);
			expect(result.cardmarket.status).toBe('failed');
		});
	});

	it('by default writes price_trends from the history', async () => {
		await withImported(async (ctx) => {
			await run(ctx, both());
			await ensureMonthPartitions(ctx.sql, '2026-09-01', 'cardmarket_price_history');
			await ctx.sql`
				INSERT INTO cardmarket_price_history (id_product, trend, date)
				SELECT id_product, 1, '2026-09-20' FROM cardmarket_prices_current WHERE trend > 1`;
			await run(ctx, both());
			expect(await count(ctx, 'price_trends')).toBeGreaterThan(0);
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

	describe('offerte e venditori per l’ottimizzatore (fase 5)', () => {
		it('salva le offerte dei venditori UE sulle stampe e i venditori con le spedizioni', async () => {
			await withImported(async (ctx) => {
				const result = await run(ctx, both());
				expect(result.cardtrader.status).toBe('succeeded');
				const counts = result.cardtrader.status === 'succeeded' ? result.cardtrader.counts : {};
				const offers = await count(ctx, 'cardtrader_offers');
				expect(offers).toBeGreaterThan(0);
				expect(counts).toMatchObject({ offers, sellers: 3, shipping_read: 3, shipping_failed: 0 });

				const sellers = await ctx.sql<{ id: number; country: string; shipping: unknown }[]>`
					SELECT id, country, shipping FROM cardtrader_sellers ORDER BY id`;
				// the US seller (103) is outside the EU: neither its offers nor the seller are kept
				expect(sellers.map((s) => [s.id, s.country])).toEqual([
					[100, 'IT'],
					[101, 'IT'],
					[102, 'DE']
				]);
				expect(sellers[0].shipping).toEqual([FAKE_SHIPPING]);
				const [{ n: us }] = await ctx.sql<{ n: number }[]>`
					SELECT count(*)::int AS n FROM cardtrader_offers WHERE seller_id = 103`;
				expect(us).toBe(0);

				// every offer sits on a printing in its own language, Played as condition 4
				const [{ n: orphans }] = await ctx.sql<{ n: number }[]>`
					SELECT count(*)::int AS n FROM cardtrader_offers o
					LEFT JOIN printings p ON p.id = o.printing_id WHERE p.id IS NULL`;
				expect(orphans).toBe(0);
				const conditions = await ctx.sql<{ condition: number; seller_id: number }[]>`
					SELECT DISTINCT condition, seller_id FROM cardtrader_offers ORDER BY 1, 2`;
				expect(conditions).toEqual([
					{ condition: 1, seller_id: 101 },
					{ condition: 1, seller_id: 102 },
					{ condition: 4, seller_id: 100 }
				]);
			});
		});

		it('rilegge le spedizioni solo dopo 7 giorni e conta gli errori senza fallire', async () => {
			await withImported(async (ctx) => {
				await run(ctx, both());
				// a seller seen today that CardTrader no longer knows: its shipping fails, the job does not
				await ctx.sql`
					INSERT INTO cardtrader_sellers (id, username, country, pro, zero, seen_on)
					VALUES (999, 'ghost', 'IT', false, false, ${TODAY})`;
				await ctx.sql`
					UPDATE cardtrader_sellers SET shipping_checked_at = now() - interval '8 days' WHERE id = 100`;
				const again = await run(ctx, both());
				expect(again.cardtrader.status).toBe('succeeded');
				expect(again.cardtrader.status === 'succeeded' && again.cardtrader.counts).toMatchObject({
					shipping_read: 1,
					shipping_failed: 1
				});
			});
		});

		it('cancella i venditori senza offerte da più di 30 giorni', async () => {
			await withImported(async (ctx) => {
				await ctx.sql`
					INSERT INTO cardtrader_sellers (id, username, country, pro, zero, seen_on)
					VALUES (998, 'old', 'IT', false, false, '2026-09-01'), (997, 'recent', 'IT', false, false, '2026-10-01')`;
				await run(ctx, both());
				const ids = (
					await ctx.sql<{ id: number }[]>`SELECT id FROM cardtrader_sellers WHERE id > 900`
				).map((r) => r.id);
				expect(ids).toEqual([997]);
			});
		});

		it('un secondo giro sostituisce le offerte invece di aggiungerle', async () => {
			await withImported(async (ctx) => {
				await run(ctx, both());
				const first = await count(ctx, 'cardtrader_offers');
				await run(ctx, both());
				expect(await count(ctx, 'cardtrader_offers')).toBe(first);
			});
		});
	});
});
