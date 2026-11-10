import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ScanConfig } from '../../src/lib/server/scan/config.ts';
import { createFakeReader } from '../../src/lib/server/scan/fake-reader.ts';
import type { ScanReader } from '../../src/lib/server/scan/reader.ts';
import { purgeScans } from '../../src/lib/server/scan/retention.ts';
import { createScanService } from '../../src/lib/server/scan/service.ts';
import { buildMiniIndex } from '../unit/search/mini-index.ts';
import { withTestDb, type TestDbContext } from './setup';

const config: ScanConfig = {
	apiKey: 'sk-test',
	model: 'claude-haiku-5-5',
	effort: 'low',
	dailyBudgetUsd: 1
};
const NOW = new Date('2026-11-06T12:00:00Z');
const index = buildMiniIndex();
const photo = new Uint8Array(readFileSync(new URL('../fixtures/scan/w301.jpg', import.meta.url)));

/** The fake reader, with token counts so that each reading costs something. */
function countingReader(): ScanReader & { calls: number } {
	const fake = createFakeReader();
	const reader = {
		calls: 0,
		async read(bytes: Uint8Array) {
			reader.calls++;
			const call = await fake.read(bytes);
			return { ...call, usage: { input_tokens: 2000, output_tokens: 50 } };
		}
	};
	return reader;
}

async function user(ctx: TestDbContext, name = 'Jace'): Promise<string> {
	const [{ id }] = await ctx.sql<{ id: string }[]>`
		INSERT INTO users (display_name) VALUES (${name}) RETURNING id`;
	return id;
}

function service(ctx: TestDbContext, over: Partial<Parameters<typeof createScanService>[0]> = {}) {
	const reader = countingReader();
	return {
		reader,
		scan: createScanService({
			db: ctx.db,
			config,
			reader,
			index: () => index,
			now: () => NOW,
			...over
		})
	};
}

const usage = async (ctx: TestDbContext, userId: string) =>
	(
		await ctx.sql<{ count: number }[]>`
			SELECT count FROM scan_usage WHERE user_id = ${userId} AND day = '2026-11-06'`
	)[0]?.count ?? 0;
const requests = (ctx: TestDbContext) =>
	ctx.sql<Record<string, unknown>[]>`SELECT * FROM scan_requests ORDER BY id`;

afterEach(() => vi.restoreAllMocks());

describe('scan service', () => {
	it('reads, matches, counts the photo and logs the request without the user', async () => {
		await withTestDb(async (ctx) => {
			const id = await user(ctx);
			const { scan } = service(ctx);
			const result = await scan.scan(id, photo);
			expect(result).toMatchObject({
				status: 'recognized',
				candidate: { name: 'Sol Ring', set: 'fdc', cn: '286' }
			});
			expect(await usage(ctx, id)).toBe(1);
			const [row] = await requests(ctx);
			expect(row).toMatchObject({
				status: 'recognized',
				model: 'claude-haiku-5-5',
				input_tokens: 2000,
				output_tokens: 50
			});
			expect(Number(row.cost_usd)).toBeGreaterThan(0);
			expect(row.prompt_version).toMatch(/^[0-9a-f]{12}$/);
			expect(Object.keys(row).some((k) => /user|photo|image/.test(k))).toBe(false);
		});
	});

	it('is disabled without a configuration, and loading without an index', async () => {
		await withTestDb(async (ctx) => {
			const id = await user(ctx);
			expect(await service(ctx, { config: null }).scan.scan(id, photo)).toEqual({
				status: 'disabled'
			});
			expect(await service(ctx, { index: () => null }).scan.scan(id, photo)).toEqual({
				status: 'loading'
			});
			expect(await usage(ctx, id)).toBe(0);
			expect(await requests(ctx)).toHaveLength(0);
		});
	});

	it('stops at the daily budget without calling Claude or counting the photo', async () => {
		await withTestDb(async (ctx) => {
			const id = await user(ctx);
			await ctx.sql`
				INSERT INTO scan_requests (created_at, status, model, cost_usd)
				VALUES ('2026-11-06T01:00:00Z', 'recognized', 'claude-haiku-5-5', 1)`;
			const { scan, reader } = service(ctx);
			expect(await scan.scan(id, photo)).toEqual({ status: 'budget' });
			expect(reader.calls).toBe(0);
			expect(await usage(ctx, id)).toBe(0);
		});
	});

	it('ignores yesterday’s spending', async () => {
		await withTestDb(async (ctx) => {
			const id = await user(ctx);
			await ctx.sql`
				INSERT INTO scan_requests (created_at, status, model, cost_usd)
				VALUES ('2026-11-05T23:00:00Z', 'recognized', 'claude-haiku-5-5', 5)`;
			expect((await service(ctx).scan.scan(id, photo)).status).toBe('recognized');
		});
	});

	it('stops at 300 photos a day', async () => {
		await withTestDb(async (ctx) => {
			const id = await user(ctx);
			const other = await user(ctx, 'Liliana');
			await ctx.sql`INSERT INTO scan_usage (user_id, day, count) VALUES (${id}, '2026-11-06', 300)`;
			const { scan, reader } = service(ctx);
			expect(await scan.scan(id, photo)).toEqual({ status: 'limited' });
			expect(reader.calls).toBe(0);
			expect((await scan.scan(other, photo)).status).toBe('recognized');
		});
	});

	it('lets only one of three parallel photos through at 299', async () => {
		await withTestDb(async (ctx) => {
			const id = await user(ctx);
			await ctx.sql`INSERT INTO scan_usage (user_id, day, count) VALUES (${id}, '2026-11-06', 299)`;
			const { scan, reader } = service(ctx);
			const results = await Promise.all([1, 2, 3].map(() => scan.scan(id, photo)));
			expect(results.filter((r) => r.status === 'limited')).toHaveLength(2);
			expect(reader.calls).toBe(1);
			expect(await usage(ctx, id)).toBe(300);
		});
	});

	it('logs a failed reading as an error, never with the photo', async () => {
		await withTestDb(async (ctx) => {
			const id = await user(ctx);
			const base64 = Buffer.from(photo).toString('base64');
			const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
			const reader: ScanReader = {
				async read() {
					throw new Error(`upstream failed for ${base64}`);
				}
			};
			expect(await service(ctx, { reader }).scan.scan(id, photo)).toEqual({ status: 'error' });
			const [row] = await requests(ctx);
			expect(row.status).toBe('error');
			expect(await usage(ctx, id)).toBe(1);
			const logged = JSON.stringify(errors.mock.calls);
			expect(logged).toContain('[scan] read failed');
			expect(logged).not.toContain(base64.slice(0, 40));
		});
	});
});

describe('purgeScans', () => {
	it('keeps the log 180 days and the counters until the day is over', async () => {
		await withTestDb(async (ctx) => {
			const id = await user(ctx);
			await ctx.sql`
				INSERT INTO scan_requests (created_at, status, model) VALUES
					('2026-05-09T00:00:00Z', 'recognized', 'm'),
					('2026-05-11T00:00:00Z', 'recognized', 'm')`;
			await ctx.sql`
				INSERT INTO scan_usage (user_id, day, count) VALUES
					(${id}, '2026-11-05', 4), (${id}, '2026-11-06', 2)`;
			expect(await purgeScans(ctx.sql, NOW)).toEqual({ requests: 1, usage: 1 });
			expect(await usage(ctx, id)).toBe(2);
		});
	});
});
