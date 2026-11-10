import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { desc } from 'drizzle-orm';
import postgres from 'postgres';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureMonthPartitions } from '../../src/lib/server/import/partitions.ts';
import { runImport } from '../../src/lib/server/import/run-import.ts';
import { createStaging, swapStaging } from '../../src/lib/server/import/staging.ts';
import {
	importRuns,
	oracleCards,
	printings,
	rulings,
	sets
} from '../../src/lib/server/db/schema.ts';
import type { ScryfallSource } from '../../src/lib/server/scryfall/client.ts';
import { createFakeSource } from '../fixtures/fake-source.ts';
import { withTestDb, type TestDbContext } from './setup';

const TODAY = '2026-10-26';
const MINI = new URL('../fixtures/mini/', import.meta.url);
type Card = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const miniCards = (file: string): Card[] => JSON.parse(readFileSync(new URL(file, MINI), 'utf8'));

let tmpDir: string;
beforeEach(async () => {
	tmpDir = await mkdtemp(join(tmpdir(), 'tapped-import-test-'));
});
afterEach(async () => {
	await rm(tmpDir, { recursive: true, force: true });
});

const baseDeps = (ctx: TestDbContext, source: ScryfallSource) => ({
	db: ctx.db,
	sql: ctx.sql,
	source,
	tmpDir,
	today: TODAY,
	retryBaseMs: 1
});

const count = async (ctx: TestDbContext, table: string) =>
	(await ctx.sql.unsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM ${table}`))[0].n;

const stagingTables = (ctx: TestDbContext) =>
	ctx.sql<{ table_name: string }[]>`
		SELECT table_name FROM information_schema.tables
		WHERE table_schema = 'public' AND table_name LIKE '%\_staging'`;

describe('ensureMonthPartitions', () => {
	it('creates the partitions of the current and the next month, idempotently', async () => {
		await withTestDb(async (ctx) => {
			await ensureMonthPartitions(ctx.sql, '2026-12-31');
			await ensureMonthPartitions(ctx.sql, '2026-12-31');
			const rows = await ctx.sql<{ relname: string }[]>`
				SELECT c.relname FROM pg_inherits i
				JOIN pg_class c ON c.oid = i.inhrelid
				WHERE i.inhparent = 'price_snapshots'::regclass ORDER BY 1`;
			expect(rows.map((r) => r.relname)).toEqual([
				'price_snapshots_y2026m12',
				'price_snapshots_y2027m01'
			]);
		});
	});
});

describe('runImport', () => {
	it('first import fills every table, snapshots prices and logs the run', async () => {
		await withTestDb(async (ctx) => {
			const result = await runImport(baseDeps(ctx, createFakeSource()));

			expect(result.status).toBe('succeeded');
			expect(await count(ctx, 'oracle_cards')).toBe(50);
			expect(await count(ctx, 'printings')).toBe(393);
			expect(await count(ctx, 'rulings')).toBe(175);
			expect(await count(ctx, 'sets')).toBe(87);
			expect(result.counts).toMatchObject({
				oracle_cards: 50,
				printings: 393,
				rulings: 175,
				sets: 87
			});

			const priced = miniCards('all_cards.json').filter((c) =>
				Object.values(c.prices ?? {}).some((v) => v != null)
			).length;
			expect(priced).toBeGreaterThan(0);
			expect(await count(ctx, `price_snapshots WHERE date = '${TODAY}'`)).toBe(priced);
			expect(result.counts?.price_snapshots).toBe(priced);

			const [run] = await ctx.db.select().from(importRuns);
			expect(run.status).toBe('succeeded');
			expect(run.error).toBeNull();
			expect(run.finishedAt).not.toBeNull();
			expect(run.counts).toMatchObject({ oracle_cards: 50 });
			expect(Object.keys(run.bulkUpdatedAt ?? {}).sort()).toEqual([
				'all_cards',
				'oracle_cards',
				'rulings'
			]);

			// fase 10 §9: the first import marks every card as already seen
			expect(await count(ctx, 'oracle_first_seen WHERE first_seen IS NULL')).toBe(50);

			expect(await stagingTables(ctx)).toHaveLength(0);
			expect(await readdir(tmpDir)).toEqual([]);
		});
	});

	it('stores multilingual printings with their typed columns', async () => {
		await withTestDb(async (ctx) => {
			await runImport(baseDeps(ctx, createFakeSource()));
			const it = await ctx.sql<{ printed_name: string }[]>`
				SELECT printed_name FROM printings WHERE lang = 'it' AND printed_name = 'Fulmine'`;
			expect(it.length).toBeGreaterThan(0);
			const [card] = await ctx.db.select().from(oracleCards).limit(1);
			expect(card.colors).toBeInstanceOf(Array);
			expect(card.legalities).toBeTypeOf('object');
		});
	});

	it('skips when every bulk updated_at matches the last successful import', async () => {
		await withTestDb(async (ctx) => {
			const source = createFakeSource();
			await runImport(baseDeps(ctx, source));
			const snapshotsBefore = await count(ctx, 'price_snapshots');
			const download = vi.spyOn(source, 'download');

			const second = await runImport(baseDeps(ctx, source));

			expect(second.status).toBe('skipped');
			expect(download).not.toHaveBeenCalled();
			expect(await count(ctx, 'oracle_cards')).toBe(50);
			expect(await count(ctx, 'price_snapshots')).toBe(snapshotsBefore);
			const runs = await ctx.db.select().from(importRuns).orderBy(desc(importRuns.id));
			expect(runs.map((r) => r.status)).toEqual(['skipped', 'succeeded']);
		});
	});

	it('only Scryfall runs count when deciding to skip (price runs do not)', async () => {
		await withTestDb(async (ctx) => {
			const source = createFakeSource();
			await runImport(baseDeps(ctx, source));
			await ctx.db.insert(importRuns).values({ status: 'succeeded', kind: 'cardmarket' });

			expect((await runImport(baseDeps(ctx, source))).status).toBe('skipped');
			const [last] = await ctx.db.select().from(importRuns).orderBy(desc(importRuns.id)).limit(1);
			expect(last.kind).toBe('scryfall');
		});
	});

	it('re-imports on a new updated_at without duplicating the day snapshots', async () => {
		await withTestDb(async (ctx) => {
			await runImport(baseDeps(ctx, createFakeSource()));
			const snapshots = await count(ctx, 'price_snapshots');

			const second = await runImport(
				baseDeps(ctx, createFakeSource({ updatedAt: '2026-10-02T09:00:00.000+00:00' }))
			);

			expect(second.status).toBe('succeeded');
			expect(await count(ctx, 'price_snapshots')).toBe(snapshots);
			expect(await count(ctx, 'oracle_cards')).toBe(50);
			expect(await count(ctx, 'printings')).toBe(393);
			expect(await count(ctx, 'rulings')).toBe(175);
			expect(await count(ctx, 'sets')).toBe(87);
		});
	});

	it('imports again after a failed run (a failure is not a baseline for skipping)', async () => {
		await withTestDb(async (ctx) => {
			const broken: ScryfallSource = {
				...createFakeSource(),
				download: async () => {
					throw new Error('boom');
				}
			};
			expect((await runImport(baseDeps(ctx, broken))).status).toBe('failed');
			expect((await runImport(baseDeps(ctx, createFakeSource()))).status).toBe('succeeded');
		});
	});

	it('fails the sanity check when a bulk shrinks by more than 5%', async () => {
		await withTestDb(async (ctx) => {
			await runImport(baseDeps(ctx, createFakeSource()));
			const small = miniCards('oracle_cards.json').slice(0, 40);

			const result = await runImport(
				baseDeps(
					ctx,
					createFakeSource({
						updatedAt: '2026-10-02T09:00:00.000+00:00',
						overrides: { 'oracle_cards.json': small }
					})
				)
			);

			expect(result.status).toBe('failed');
			expect(result.error).toContain('sanità');
			expect(await count(ctx, 'oracle_cards')).toBe(50);
			expect(await count(ctx, 'printings')).toBe(393);
			const [run] = await ctx.db.select().from(importRuns).orderBy(desc(importRuns.id)).limit(1);
			expect(run.status).toBe('failed');
			expect(run.error).toContain('sanità');
			expect(await stagingTables(ctx)).toHaveLength(0);
		});
	});

	it('does not run the sanity check on empty tables', async () => {
		await withTestDb(async (ctx) => {
			const small = miniCards('oracle_cards.json').slice(0, 10);
			const keep = new Set(small.map((c) => c.oracle_id));
			const result = await runImport(
				baseDeps(
					ctx,
					createFakeSource({
						overrides: {
							'oracle_cards.json': small,
							'all_cards.json': miniCards('all_cards.json').filter((c) => keep.has(c.oracle_id))
						}
					})
				)
			);
			expect(result.status).toBe('succeeded');
			expect(await count(ctx, 'oracle_cards')).toBe(10);
		});
	});

	it('sends NOTIFY cards_updated only for successful imports', async () => {
		await withTestDb(async (ctx) => {
			const listener = postgres(ctx.url, { max: 1 });
			let notified = 0;
			await listener.listen('cards_updated', () => {
				notified++;
			});
			try {
				const settle = () => new Promise((r) => setTimeout(r, 300));

				await runImport(baseDeps(ctx, createFakeSource()));
				await settle();
				expect(notified).toBe(1);

				await runImport(baseDeps(ctx, createFakeSource())); // skipped
				await settle();
				expect(notified).toBe(1);

				await runImport(
					baseDeps(
						ctx,
						createFakeSource({
							updatedAt: '2026-10-02T09:00:00.000+00:00',
							overrides: { 'oracle_cards.json': miniCards('oracle_cards.json').slice(0, 40) }
						})
					)
				); // failed
				await settle();
				expect(notified).toBe(1);

				await runImport(
					baseDeps(ctx, createFakeSource({ updatedAt: '2026-10-03T09:00:00.000+00:00' }))
				);
				await settle();
				expect(notified).toBe(2);
			} finally {
				await listener.end();
			}
		});
	});

	it('fails cleanly when a download throws: data intact, staging removed, tmp cleaned', async () => {
		await withTestDb(async (ctx) => {
			await runImport(baseDeps(ctx, createFakeSource()));
			const good = createFakeSource({ updatedAt: '2026-10-02T09:00:00.000+00:00' });
			const download = vi.fn(async (uri: string, dest: string) => {
				if (uri === 'all_cards.json') throw new Error('network down');
				await good.download(uri, dest);
			});

			const result = await runImport(baseDeps(ctx, { ...good, download }));

			expect(result.status).toBe('failed');
			expect(result.error).toContain('network down');
			expect(download.mock.calls.filter(([uri]) => uri === 'all_cards.json')).toHaveLength(3);
			expect(await count(ctx, 'oracle_cards')).toBe(50);
			expect(await count(ctx, 'printings')).toBe(393);
			expect(await count(ctx, 'rulings')).toBe(175);
			expect(await stagingTables(ctx)).toHaveLength(0);
			expect(await readdir(tmpDir)).toEqual([]);
			const [run] = await ctx.db.select().from(importRuns).orderBy(desc(importRuns.id)).limit(1);
			expect(run.status).toBe('failed');
			expect(run.error).toContain('network down');
		});
	});

	it('retries a download that fails transiently and removes the partial file', async () => {
		await withTestDb(async (ctx) => {
			const good = createFakeSource();
			let failures = 0;
			const download = vi.fn(async (uri: string, dest: string) => {
				if (uri === 'rulings.json' && failures < 2) {
					failures++;
					await good.download('sets.json', dest); // leaves a partial file behind
					throw new Error('connection reset');
				}
				await good.download(uri, dest);
			});

			const result = await runImport(baseDeps(ctx, { ...good, download }));

			expect(result.status).toBe('succeeded');
			expect(download.mock.calls.filter(([uri]) => uri === 'rulings.json')).toHaveLength(3);
			expect(await count(ctx, 'rulings')).toBe(175);
		});
	});

	it('rolls the swap back entirely when the transaction fails', async () => {
		await withTestDb(async (ctx) => {
			await runImport(baseDeps(ctx, createFakeSource()));
			// Duplicate (set, collector number, lang) violates a unique index during the swap.
			const dup = miniCards('all_cards.json');
			dup.push({ ...dup[0], id: '00000000-0000-4000-8000-000000000001' });

			const result = await runImport(
				baseDeps(
					ctx,
					createFakeSource({
						updatedAt: '2026-10-02T09:00:00.000+00:00',
						overrides: { 'all_cards.json': dup }
					})
				)
			);

			expect(result.status).toBe('failed');
			expect(await count(ctx, 'oracle_cards')).toBe(50);
			expect(await count(ctx, 'printings')).toBe(393);
			expect(await count(ctx, 'rulings')).toBe(175);
			expect(await count(ctx, 'sets')).toBe(87);
			expect(await stagingTables(ctx)).toHaveLength(0);
		});
	});

	it('refuses to run while another import holds the lock, leaving the first run intact', async () => {
		await withTestDb(async (ctx) => {
			const good = createFakeSource();
			let release!: () => void;
			const gate = new Promise<void>((resolve) => (release = resolve));
			let started!: () => void;
			const downloading = new Promise<void>((resolve) => (started = resolve));
			const slow: ScryfallSource = {
				...good,
				download: async (uri, dest) => {
					started();
					await gate;
					await good.download(uri, dest);
				}
			};

			const first = runImport(baseDeps(ctx, slow));
			await downloading;

			const second = await runImport(baseDeps(ctx, createFakeSource()));
			expect(second).toEqual({ status: 'failed', error: 'Import già in corso' });
			expect(await count(ctx, 'oracle_cards')).toBe(0);

			release();
			expect((await first).status).toBe('succeeded');
			expect(await count(ctx, 'oracle_cards')).toBe(50);
			expect(await count(ctx, 'printings')).toBe(393);
			const runs = await ctx.db.select().from(importRuns).orderBy(importRuns.id);
			expect(runs.map((r) => r.status)).toEqual(['succeeded', 'failed']);
			expect(runs[1].error).toBe('Import già in corso');

			// The lock is released at the end: a later run goes through (here: nothing new -> skipped).
			expect((await runImport(baseDeps(ctx, good))).status).toBe('skipped');
		});
	});

	it('swap re-checks sanity inside its transaction and rolls back on emptied staging', async () => {
		await withTestDb(async (ctx) => {
			await runImport(baseDeps(ctx, createFakeSource()));
			await createStaging(ctx.sql); // empty staging, as if another run had recreated it

			await expect(swapStaging(ctx.sql)).rejects.toThrow('sanità');

			expect(await count(ctx, 'oracle_cards')).toBe(50);
			expect(await count(ctx, 'printings')).toBe(393);
			expect(await count(ctx, 'rulings')).toBe(175);
			expect(await count(ctx, 'sets')).toBe(87);
		});
	});

	it('pings the healthcheck only for succeeded and skipped runs', async () => {
		await withTestDb(async (ctx) => {
			const fetchImpl = vi.fn(async () => new Response('OK'));
			const deps = (source: ScryfallSource) => ({
				...baseDeps(ctx, source),
				healthcheckUrl: 'https://hc.example/ping/abc',
				fetchImpl: fetchImpl as unknown as typeof fetch
			});

			await runImport(deps(createFakeSource())); // succeeded
			expect(fetchImpl).toHaveBeenCalledTimes(1);
			expect(fetchImpl.mock.calls[0][0]).toBe('https://hc.example/ping/abc');

			await runImport(deps(createFakeSource())); // skipped
			expect(fetchImpl).toHaveBeenCalledTimes(2);

			const failing: ScryfallSource = {
				...createFakeSource({ updatedAt: '2026-10-02T09:00:00.000+00:00' }),
				download: async () => {
					throw new Error('boom');
				}
			};
			expect((await runImport(deps(failing))).status).toBe('failed');
			expect(fetchImpl).toHaveBeenCalledTimes(2);
		});
	});

	it('does not fail the import when the healthcheck ping fails', async () => {
		await withTestDb(async (ctx) => {
			const error = vi.spyOn(console, 'error').mockImplementation(() => {});
			const fetchImpl = vi.fn(async () => {
				throw new Error('hc down');
			});
			const result = await runImport({
				...baseDeps(ctx, createFakeSource()),
				healthcheckUrl: 'https://hc.example/ping/abc',
				fetchImpl: fetchImpl as unknown as typeof fetch
			});
			expect(result.status).toBe('succeeded');
			expect(error).toHaveBeenCalled();
			error.mockRestore();
		});
	});

	it('replaces rulings, sets and printings instead of appending them', async () => {
		await withTestDb(async (ctx) => {
			await runImport(baseDeps(ctx, createFakeSource()));
			await runImport(
				baseDeps(ctx, createFakeSource({ updatedAt: '2026-10-02T09:00:00.000+00:00' }))
			);
			expect((await ctx.db.select().from(rulings)).length).toBe(175);
			expect((await ctx.db.select().from(sets)).length).toBe(87);
			expect((await ctx.db.select().from(printings)).length).toBe(393);
		});
	});
});
