import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runImport } from '../../src/lib/server/import/run-import.ts';
import { getSetByCode, listSetsByYear } from '../../src/lib/server/pages/sets.ts';
import { createFakeSource } from '../fixtures/fake-source.ts';
import { withTestDb, type TestDbContext } from './setup';

let tmpDir: string;
beforeEach(async () => {
	tmpDir = await mkdtemp(join(tmpdir(), 'grimorio-sets-test-'));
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
}

describe('listSetsByYear', () => {
	it('groups every set by year, newest year first', async () => {
		await withTestDb(async (ctx) => {
			await seed(ctx);
			const years = await listSetsByYear(ctx.db);
			const numbers = years.map((y) => y.year);
			expect(numbers).toEqual([...numbers].sort((a, b) => b - a));
			expect(new Set(numbers).size).toBe(numbers.length);
			expect(numbers[0]).toBe(2027);
			expect(numbers.at(-1)).toBe(1995);
			// nothing is left out: tokens and memorabilia included
			const codes = years.flatMap((y) => y.sets.map((s) => s.code));
			expect(codes).toEqual(expect.arrayContaining(['tecl', '30a', 'tle', 'pmei']));
			expect(codes).toHaveLength(87);
		});
	});

	it('sorts the sets of a year by release date (newest first), then by name', async () => {
		await withTestDb(async (ctx) => {
			await seed(ctx);
			const years = await listSetsByYear(ctx.db);
			const y2026 = years.find((y) => y.year === 2026)!;
			for (const set of y2026.sets) expect(set.releasedAt!.startsWith('2026')).toBe(true);
			const dates = y2026.sets.map((s) => s.releasedAt!);
			expect(dates).toEqual([...dates].sort().reverse());
			// two sets share 2026-11-13: ordered by name
			const names = y2026.sets.filter((s) => s.releasedAt === '2026-11-13').map((s) => s.name);
			expect(names).toEqual(['Star Trek', 'Star Trek Commander', 'Stardates']);
			expect(y2026.sets[0]).toMatchObject({
				setType: expect.any(String),
				iconSvgUri: expect.stringContaining('svgs.scryfall.io'),
				cardCount: expect.any(Number)
			});
		});
	});
});

describe('getSetByCode', () => {
	it('finds a set by code, case-insensitively', async () => {
		await withTestDb(async (ctx) => {
			await seed(ctx);
			expect(await getSetByCode(ctx.db, 'tle')).toMatchObject({
				code: 'tle',
				name: 'Avatar: The Last Airbender Eternal',
				releasedAt: '2025-11-21',
				cardCount: 317
			});
			expect((await getSetByCode(ctx.db, 'TLE'))?.code).toBe('tle');
		});
	});

	it('returns null for an unknown code', async () => {
		await withTestDb(async (ctx) => {
			await seed(ctx);
			expect(await getSetByCode(ctx.db, 'nope')).toBeNull();
			expect(await getSetByCode(ctx.db, '')).toBeNull();
		});
	});
});
