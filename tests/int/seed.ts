import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect } from 'vitest';
import { runImport } from '../../src/lib/server/import/run-import.ts';
import { loadIndex, type SearchIndex } from '../../src/lib/server/index/build.ts';
import { createFakeSource } from '../fixtures/fake-source.ts';
import { withTestDb, type TestDbContext } from './setup';

/** Importa le fixture `mini` nel database di prova e ne costruisce l'indice. */
export async function seedFixtures(ctx: TestDbContext): Promise<SearchIndex> {
	const tmpDir = await mkdtemp(join(tmpdir(), 'grimorio-seed-'));
	try {
		const result = await runImport({
			db: ctx.db,
			sql: ctx.sql,
			source: createFakeSource(),
			tmpDir,
			today: '2026-10-26',
			retryBaseMs: 1
		});
		expect(result.status).toBe('succeeded');
		return await loadIndex(ctx.db);
	} finally {
		await rm(tmpDir, { recursive: true, force: true });
	}
}

/**
 * Un database con le fixture importate, creato una volta per file (`beforeAll`) e condiviso dai test
 * che solo leggono. Restituisce una funzione da chiamare dentro i test.
 */
export function useSeededDb(): () => { ctx: TestDbContext; index: SearchIndex } {
	let state: { ctx: TestDbContext; index: SearchIndex } | undefined;
	let release!: () => void;
	const held = new Promise<void>((resolve) => (release = resolve));
	let finished: Promise<void> | undefined;

	beforeAll(async () => {
		await new Promise<void>((ready, fail) => {
			finished = withTestDb(async (ctx) => {
				try {
					state = { ctx, index: await seedFixtures(ctx) };
				} catch (err) {
					fail(err);
					return;
				}
				ready();
				await held; // il database resta finché non finiscono i test del file
			}).catch(fail);
		});
	}, 120_000);

	afterAll(async () => {
		release();
		await finished;
	}, 60_000);

	return () => {
		if (!state) throw new Error('database di prova non pronto');
		return state;
	};
}
