import { describe, expect, it } from 'vitest';
import { oddsOf, percentLabel } from '../../../../src/lib/deck/trial/odds.ts';

describe('oddsOf', () => {
	it('the nearest fraction with at most 10 below', () => {
		expect(oddsOf(0.75)).toEqual({ kind: 'fraction', k: 3, n: 4 });
		expect(oddsOf(0.5)).toEqual({ kind: 'fraction', k: 1, n: 2 });
		expect(oddsOf(0.12)).toEqual({ kind: 'fraction', k: 1, n: 8 });
		expect(oddsOf(0.33)).toEqual({ kind: 'fraction', k: 1, n: 3 });
		expect(oddsOf(0.4)).toEqual({ kind: 'fraction', k: 2, n: 5 });
		// between 5% and 7.5% «1 in 10» would double it
		expect(oddsOf(0.06)).toEqual({ kind: 'fraction', k: 1, n: 20 });
		expect(oddsOf(0.09)).toEqual({ kind: 'fraction', k: 1, n: 10 });
		expect(oddsOf(0.15)).toEqual({ kind: 'fraction', k: 1, n: 7 });
	});

	it('words for the ends', () => {
		expect(oddsOf(0)).toEqual({ kind: 'never' });
		expect(oddsOf(1)).toEqual({ kind: 'always' });
		expect(oddsOf(0.03)).toEqual({ kind: 'rare' });
		expect(oddsOf(0.97)).toEqual({ kind: 'almost' });
	});
});

describe('percentLabel', () => {
	it('whole numbers, never 0% or 100% for what can happen or fail', () => {
		expect(percentLabel(0.754)).toBe('75%');
		expect(percentLabel(0.004)).toBe('<1%');
		expect(percentLabel(0.996)).toBe('>99%');
		expect(percentLabel(0)).toBe('0%');
		expect(percentLabel(1)).toBe('100%');
	});
});
