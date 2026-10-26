import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '../../src/lib/server/db/client.ts';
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
	tmpDir = await mkdtemp(join(tmpdir(), 'grimorio-holder-test-'));
});
afterEach(async () => {
	await __resetIndexHolderForTests();
	await rm(tmpDir, { recursive: true, force: true });
});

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
});
