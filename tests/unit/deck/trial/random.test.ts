import { describe, expect, it } from 'vitest';
import { cryptoRng, newSeed, seeded, shuffle } from '../../../../src/lib/deck/trial/random.ts';

const take = (rng: () => number, n: number) => Array.from({ length: n }, rng);

describe('seeded', () => {
	it('gives the same numbers for the same seed, in [0, 1)', () => {
		const a = take(seeded(42), 50);
		expect(take(seeded(42), 50)).toEqual(a);
		expect(take(seeded(43), 50)).not.toEqual(a);
		expect(a.every((x) => x >= 0 && x < 1)).toBe(true);
	});
});

describe('cryptoRng and newSeed', () => {
	it('give numbers in range', () => {
		expect(take(cryptoRng(), 100).every((x) => x >= 0 && x < 1)).toBe(true);
		const seed = newSeed();
		expect(Number.isInteger(seed) && seed >= 0 && seed < 2 ** 32).toBe(true);
	});
});

describe('shuffle', () => {
	it('is a permutation, in place, the same for the same seed', () => {
		const items = Array.from({ length: 60 }, (_, i) => i);
		const once = shuffle([...items], seeded(7));
		expect([...once].sort((a, b) => a - b)).toEqual(items);
		expect(once).not.toEqual(items);
		expect(shuffle([...items], seeded(7))).toEqual(once);
		const array = [...items];
		expect(shuffle(array, seeded(1))).toBe(array);
	});
});
