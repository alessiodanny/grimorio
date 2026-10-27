import { describe, expect, it } from 'vitest';
import { getSetByCode, listSetsByYear } from '../../src/lib/server/pages/sets.ts';
import { useSeededDb } from './seed';

const seeded = useSeededDb();

describe('listSetsByYear', () => {
	it('groups every set by year, newest year first', async () => {
		const years = await listSetsByYear(seeded().ctx.db);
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

	it('sorts the sets of a year by release date (newest first), then by name', async () => {
		const years = await listSetsByYear(seeded().ctx.db);
		const y2026 = years.find((y) => y.year === 2026)!;
		for (const set of y2026.sets) expect(set.releasedAt!.startsWith('2026')).toBe(true);
		const dates = y2026.sets.map((s) => s.releasedAt!);
		expect(dates).toEqual([...dates].sort().reverse());
		// three sets share 2026-11-13: ordered by name
		const names = y2026.sets.filter((s) => s.releasedAt === '2026-11-13').map((s) => s.name);
		expect(names).toEqual(['Star Trek', 'Star Trek Commander', 'Stardates']);
		expect(y2026.sets[0]).toMatchObject({
			setType: expect.any(String),
			iconSvgUri: expect.stringContaining('svgs.scryfall.io'),
			cardCount: expect.any(Number)
		});
	});
});

describe('getSetByCode', () => {
	it('finds a set by code, case-insensitively', async () => {
		const { db } = seeded().ctx;
		expect(await getSetByCode(db, 'tle')).toMatchObject({
			code: 'tle',
			name: 'Avatar: The Last Airbender Eternal',
			releasedAt: '2025-11-21',
			cardCount: 317
		});
		expect((await getSetByCode(db, 'TLE'))?.code).toBe('tle');
	});

	it('returns null for an unknown code', async () => {
		const { db } = seeded().ctx;
		expect(await getSetByCode(db, 'nope')).toBeNull();
		expect(await getSetByCode(db, '')).toBeNull();
	});
});
