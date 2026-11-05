import { describe, expect, it } from 'vitest';
import { euroScale } from '#lib/ui/chart-scale.ts';

describe('euroScale', () => {
	it('distinct ticks when the prices are a few cents apart (0,02 € to 0,03 €)', () => {
		const { ticks } = euroScale([2, 3]);
		expect(new Set(ticks).size).toBe(ticks.length);
	});
	it('ticks cover the values', () => {
		const { min, max } = euroScale([120, 480]);
		expect(min).toBeLessThanOrEqual(120);
		expect(max).toBeGreaterThanOrEqual(480);
	});
	it('a default axis without values', () => expect(euroScale([]).ticks).toEqual([0, 50, 100]));
});
