import { describe, expect, it } from 'vitest';
import { buildVectors, cosine, SELF, tokenize } from '../../../src/lib/budget/text.ts';

describe('tokenize', () => {
	it('words without stop words, pairs of words, the card name as a stand-in', () => {
		expect(tokenize('lightning bolt deals 3 damage to any target.', ['lightning bolt'])).toEqual([
			SELF,
			'deals',
			'3',
			'damage',
			'any',
			'target',
			`${SELF} deals`,
			'deals 3',
			'3 damage',
			'damage any',
			'any target'
		]);
	});

	it('keeps mana symbols and power/toughness changes', () => {
		expect(tokenize('{t}: add {c}{c}.', [])).toEqual([
			'{t}',
			'add',
			'{c}{c}',
			'{t} add',
			'add {c}{c}'
		]);
		expect(tokenize('target creature gets +3/+3', []).slice(0, 3)).toEqual([
			'target',
			'creature',
			'gets'
		]);
	});
});

describe('buildVectors and cosine', () => {
	const docs = [
		tokenize('shock deals 2 damage to any target.', ['shock']),
		tokenize('lightning bolt deals 3 damage to any target.', ['lightning bolt']),
		tokenize('counter target spell.', []),
		tokenize('counter target spell unless its controller pays {3}.', []),
		tokenize('draw two cards.', [])
	];
	const v = buildVectors(docs);

	it('is 1 for the same text and 0 with nothing in common', () => {
		expect(cosine(v[0], v[0])).toBeCloseTo(1, 5);
		expect(cosine(v[0], v[4])).toBe(0);
	});

	it('ranks the closer text higher', () => {
		expect(cosine(v[0], v[1])).toBeGreaterThan(cosine(v[0], v[2]));
		expect(cosine(v[2], v[3])).toBeGreaterThan(cosine(v[2], v[0]));
	});

	it('drops terms of a single document', () => {
		// "two cards" and "draw" appear only in the last text
		expect(v[4].ids.length).toBe(0);
		expect(cosine(v[4], v[4])).toBe(0);
	});
});
