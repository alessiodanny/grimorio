import { describe, expect, it } from 'vitest';
import { trendBadge } from '#lib/ui/trend-badge.ts';

describe('trendBadge', () => {
	it('nothing below 10%', () =>
		expect(
			trendBadge({ direction: 'flat', change: 0.09, days: 30, source: 'cardmarket' })
		).toBeNull());
	it('up from 10%', () =>
		expect(trendBadge({ direction: 'up', change: 0.1, days: 30, source: 'cardmarket' })).toEqual({
			direction: 'up',
			short: '▲ 10%',
			change: '+10%'
		}));
	it('nothing above -10%', () =>
		expect(
			trendBadge({ direction: 'flat', change: -0.084, days: 30, source: 'cardtrader' })
		).toBeNull());
	it('down from -10%, rounded like the card page (−12.5% is −12%)', () =>
		expect(
			trendBadge({ direction: 'down', change: -0.125, days: 21, source: 'cardtrader' })
		).toEqual({
			direction: 'down',
			short: '▼ 12%',
			change: '−12%'
		}));
	it('null trend', () => expect(trendBadge(null)).toBeNull());
});
