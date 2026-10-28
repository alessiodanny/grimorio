import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '../../src/lib/server/db/client.ts';
import { loadIndex } from '../../src/lib/server/index/build.ts';
import { runImport } from '../../src/lib/server/import/run-import.ts';
import {
	__resetIndexHolderForTests,
	getIndex,
	startIndexHolder
} from '../../src/lib/server/index/holder.ts';
import { createFakeSource } from '../fixtures/fake-source.ts';
import { withTestDb, type TestDbContext } from './setup';

let tmpDir: string;
beforeEach(async () => {
	tmpDir = await mkdtemp(join(tmpdir(), 'tapped-holder-test-'));
});
afterEach(async () => {
	await __resetIndexHolderForTests();
	await rm(tmpDir, { recursive: true, force: true });
});

const deferred = () => {
	let resolve!: () => void;
	const promise = new Promise<void>((r) => (resolve = r));
	return { promise, resolve };
};

const importMini = (ctx: TestDbContext, updatedAt?: string) =>
	runImport({
		db: ctx.db,
		sql: ctx.sql,
		source: createFakeSource({ updatedAt }),
		tmpDir,
		today: '2026-10-26',
		retryBaseMs: 1
	});

async function waitFor<T>(read: () => T | null | undefined, timeoutMs = 5000): Promise<T> {
	const deadline = Date.now() + timeoutMs;
	for (;;) {
		const value = read();
		if (value) return value;
		if (Date.now() > deadline) throw new Error('timed out waiting for the index');
		await new Promise((resolve) => setTimeout(resolve, 25));
	}
}

describe('index holder', () => {
	it('is null on an empty database, then loads on NOTIFY and swaps the reference on each import', async () => {
		await withTestDb(async (ctx) => {
			expect(getIndex()).toBeNull();
			await startIndexHolder(ctx.db, ctx.sql);
			expect(getIndex()).toBeNull(); // empty DB: an index with 0 cards is not exposed

			expect((await importMini(ctx)).status).toBe('succeeded');
			const first = await waitFor(getIndex);
			expect(first.cards).toHaveLength(50);

			expect((await importMini(ctx, '2026-10-02T09:00:00.000+00:00')).status).toBe('succeeded');
			const second = await waitFor(() => {
				const current = getIndex();
				return current && current !== first ? current : null;
			});
			expect(second).not.toBe(first);
			expect(second.cards).toHaveLength(50);
		});
	});

	it('never runs two loads at once, even across a restart (dev reloads)', async () => {
		await withTestDb(async (ctx) => {
			expect((await importMini(ctx)).status).toBe('succeeded');
			let running = 0;
			let peak = 0;
			let calls = 0;
			const gate = deferred();
			const loader = async (db: Db) => {
				calls++;
				peak = Math.max(peak, ++running);
				try {
					if (calls === 1) await gate.promise; // the first load is slow
					return await loadIndex(db);
				} finally {
					running--;
				}
			};
			const first = startIndexHolder(ctx.db, ctx.sql, { loader });
			await vi.waitFor(() => expect(calls).toBe(1));
			// a dev reload: the old holder stops, a new one starts while the first load still runs
			await __resetIndexHolderForTests();
			const second = startIndexHolder(ctx.db, ctx.sql, { loader });
			await new Promise((r) => setTimeout(r, 50));
			expect(calls).toBe(1); // the second load waits
			gate.resolve();
			await Promise.all([first, second]);
			expect(peak).toBe(1);
			expect(getIndex()).not.toBeNull();
		});
	});

	it('loads an already populated database before startIndexHolder resolves', async () => {
		await withTestDb(async (ctx) => {
			await importMini(ctx);
			await startIndexHolder(ctx.db, ctx.sql);
			expect(getIndex()?.cards).toHaveLength(50);
		});
	});

	it('keeps the old index and logs when a reload fails', async () => {
		await withTestDb(async (ctx) => {
			await importMini(ctx);
			await startIndexHolder(ctx.db, ctx.sql);
			const loaded = getIndex();
			expect(loaded?.cards).toHaveLength(50);

			const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
			try {
				await startIndexHolder({} as Db, ctx.sql); // loadIndex throws on this fake db
				expect(log).toHaveBeenCalledTimes(1);
				expect(getIndex()).toBe(loaded);
			} finally {
				log.mockRestore();
			}
		});
	});

	it('registers LISTEN before the first load starts, so a NOTIFY during it is not lost', async () => {
		await withTestDb(async (ctx) => {
			await importMini(ctx);
			let calls = 0;
			const gate = deferred();
			const loader = async (db: Db) => {
				if (++calls === 1) await gate.promise;
				return loadIndex(db);
			};
			const started = startIndexHolder(ctx.db, ctx.sql, { loader });
			await waitFor(() => calls >= 1 || null);

			// the first load is still blocked: the listener is already registered
			const [{ n }] = await ctx.sql<{ n: number }[]>`
				SELECT count(*)::int AS n FROM pg_stat_activity
				WHERE query ILIKE 'listen%cards_updated%' AND pid <> pg_backend_pid()`;
			expect(n).toBe(1);

			await ctx.sql.notify('cards_updated', '');
			await new Promise((resolve) => setTimeout(resolve, 200));
			gate.resolve();
			await started;
			await waitFor(() => (calls === 2 ? true : null)); // the NOTIFY triggered one more load
			expect(getIndex()?.cards).toHaveLength(50);
		});
	});

	it('coalesces concurrent NOTIFYs into one extra reload', async () => {
		await withTestDb(async (ctx) => {
			await importMini(ctx);
			let calls = 0;
			const gate = deferred();
			const loader = async (db: Db) => {
				if (++calls === 2) await gate.promise;
				return loadIndex(db);
			};
			await startIndexHolder(ctx.db, ctx.sql, { loader });
			expect(calls).toBe(1);

			await ctx.sql.notify('cards_updated', '');
			await waitFor(() => (calls === 2 ? true : null)); // reload #2 running (blocked)
			for (let i = 0; i < 5; i++) await ctx.sql.notify('cards_updated', '');
			await new Promise((resolve) => setTimeout(resolve, 200));
			gate.resolve();
			await waitFor(() => (calls === 3 ? true : null));
			await new Promise((resolve) => setTimeout(resolve, 300));
			expect(calls).toBe(3); // five NOTIFYs while busy = one more load, not five
		});
	});

	it('reloads when the listener reconnects (onlisten), picking up changes made while it was down', async () => {
		await withTestDb(async (ctx) => {
			await importMini(ctx);
			let calls = 0;
			const loader = (db: Db) => {
				calls++;
				return loadIndex(db);
			};
			await startIndexHolder(ctx.db, ctx.sql, { loader });
			expect(calls).toBe(1);

			// kill the dedicated LISTEN connection; postgres.js reconnects and re-LISTENs
			await ctx.sql`
				SELECT pg_terminate_backend(pid) FROM pg_stat_activity
				WHERE query ILIKE 'listen%cards_updated%' AND pid <> pg_backend_pid()`;
			await waitFor(() => (calls >= 2 ? true : null));

			// and the new connection delivers NOTIFYs again
			const before = calls;
			await waitFor(() => {
				void ctx.sql.notify('cards_updated', '');
				return calls > before ? true : null;
			});
		});
	});

	it('retries with backoff while there is no index because loading failed, then stops', async () => {
		await withTestDb(async (ctx) => {
			await importMini(ctx);
			let calls = 0;
			const loader = (db: Db) => {
				if (++calls <= 3) return Promise.reject(new Error('db unreachable'));
				return loadIndex(db);
			};
			const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
			try {
				await startIndexHolder(ctx.db, ctx.sql, { loader, retryBaseMs: 5, retryMaxMs: 20 });
				expect(getIndex()).toBeNull(); // first attempt failed; start still resolved
				const index = await waitFor(getIndex);
				expect(index.cards).toHaveLength(50);
				expect(calls).toBe(4);
				expect(log).toHaveBeenCalledTimes(3);
				await new Promise((resolve) => setTimeout(resolve, 100));
				expect(calls).toBe(4); // success cancelled the retry loop
			} finally {
				log.mockRestore();
			}
		});
	});

	it('does not retry on an empty database', async () => {
		await withTestDb(async (ctx) => {
			let calls = 0;
			const loader = (db: Db) => {
				calls++;
				return loadIndex(db);
			};
			await startIndexHolder(ctx.db, ctx.sql, { loader, retryBaseMs: 5 });
			await new Promise((resolve) => setTimeout(resolve, 150));
			expect(calls).toBe(1);
			expect(getIndex()).toBeNull();
		});
	});

	it('a failed reload while an index exists keeps it and does not start the retry loop', async () => {
		await withTestDb(async (ctx) => {
			await importMini(ctx);
			let fail = false;
			let calls = 0;
			const loader = (db: Db) => {
				calls++;
				return fail ? Promise.reject(new Error('boom')) : loadIndex(db);
			};
			await startIndexHolder(ctx.db, ctx.sql, { loader, retryBaseMs: 5 });
			const loaded = getIndex();
			fail = true;
			const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
			try {
				await ctx.sql.notify('cards_updated', '');
				await waitFor(() => (calls === 2 ? true : null));
				await new Promise((resolve) => setTimeout(resolve, 100));
				expect(calls).toBe(2);
				expect(getIndex()).toBe(loaded);
			} finally {
				log.mockRestore();
			}
		});
	});
});
