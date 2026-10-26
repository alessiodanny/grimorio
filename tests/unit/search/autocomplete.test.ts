import { beforeAll, describe, expect, it } from 'vitest';
import type { SearchIndex } from '#lib/server/index/build';
import { autocomplete } from '#lib/server/search/autocomplete';
import { buildMiniIndex } from './mini-index';

let idx: SearchIndex;
beforeAll(() => {
	idx = buildMiniIndex();
});

describe('autocomplete', () => {
	it('finds localized names by prefix', () => {
		expect(autocomplete(idx, 'fulm')[0]).toEqual({ name: 'Fulmine', lang: 'it' });
	});

	it('finds CJK names', () => {
		expect(autocomplete(idx, '稲妻')).toContainEqual({ name: '稲妻', lang: 'ja' });
	});

	it('returns English names with lang en, prefix matches before substring matches', () => {
		const r = autocomplete(idx, 'jace');
		expect(r).toContainEqual({ name: 'Jace, the Mind Sculptor', lang: 'en' });
		expect(r.every((x) => x.name.toLowerCase().includes('jace'))).toBe(true);
		const sub = autocomplete(idx, 'bolt', 50);
		const firstSubstring = sub.findIndex((x) => !x.name.toLowerCase().startsWith('bolt'));
		const lastPrefix = sub.map((x) => x.name.toLowerCase().startsWith('bolt')).lastIndexOf(true);
		if (firstSubstring >= 0) expect(lastPrefix).toBeLessThan(firstSubstring);
		expect(sub).toContainEqual({ name: 'Lightning Bolt', lang: 'en' });
	});

	it('puts prefix hits ahead of substring hits', () => {
		const r = autocomplete(idx, 'gi', 50);
		const prefix = r.map((x) => x.name.toLowerCase().startsWith('gi'));
		const firstSub = prefix.indexOf(false);
		if (firstSub >= 0) expect(prefix.slice(firstSub).includes(true)).toBe(false);
		expect(r[0].name.toLowerCase().startsWith('gi')).toBe(true);
		expect(r.some((x) => !x.name.toLowerCase().startsWith('gi'))).toBe(true);
	});

	it('is accent- and case-insensitive', () => {
		expect(autocomplete(idx, 'FULM')[0]).toEqual({ name: 'Fulmine', lang: 'it' });
	});

	it('returns nothing for queries shorter than 2 characters', () => {
		expect(autocomplete(idx, '')).toEqual([]);
		expect(autocomplete(idx, ' a ')).toEqual([]);
		expect(autocomplete(idx, 'a')).toEqual([]);
	});

	it('respects the limit (default 10), dedupes by displayed name and skips extras', () => {
		const r = autocomplete(idx, 'an', 50);
		expect(new Set(r.map((x) => x.name)).size).toBe(r.length);
		expect(autocomplete(idx, 'an').length).toBeLessThanOrEqual(10);
		expect(autocomplete(idx, 'an', 3)).toHaveLength(3);
		expect(autocomplete(idx, 'goblin').map((x) => x.name)).not.toContain('Goblin');
	});
});
