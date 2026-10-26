import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildTrigrams } from '#lib/server/index/trigrams';

const names = (
	JSON.parse(readFileSync('tests/fixtures/mini/oracle_cards.json', 'utf8')) as { name: string }[]
).map((c) => c.name);

describe('buildTrigrams', () => {
	const index = buildTrigrams([...names, 'Fulmine', '稲妻', '벼락', 'Lightning Bolt']);

	it('suggests the closest names for a typo', () => {
		expect(index.similar('lightnin bolt', 5, 0.3)).toContain('Lightning Bolt');
		expect(index.similar('lightnin bolt', 5, 0.3)[0]).toBe('Lightning Bolt');
	});

	it('returns nothing when no name is similar enough', () => {
		expect(index.similar('qqqq', 5, 0.3)).toEqual([]);
		expect(index.similar('', 5, 0.3)).toEqual([]);
	});

	it('is sorted by similarity then name, limited and filtered by minSim', () => {
		const small = buildTrigrams(['Bolt B', 'Bolt A', 'Bolt', 'Zzzz']);
		expect(small.similar('bolt', 10, 0.1)).toEqual(['Bolt', 'Bolt A', 'Bolt B']);
		expect(small.similar('bolt', 2, 0.1)).toEqual(['Bolt', 'Bolt A']);
		expect(small.similar('bolt', 10, 0.9)).toEqual(['Bolt']);
	});

	it('matches accent-insensitively and returns original-case names, once', () => {
		const idx = buildTrigrams(['Lim-Dûl’s Vault', 'Lim-Dûl’s Vault']);
		expect(idx.similar("lim-dul's vault", 5, 0.5)).toEqual(['Lim-Dûl’s Vault']);
	});

	it('does not index CJK names', () => {
		expect(index.similar('稲妻', 5, 0.1)).toEqual([]);
		expect(index.similar('fulmine', 5, 0.5)).toEqual(['Fulmine']);
	});
});
