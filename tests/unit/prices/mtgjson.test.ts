import { describe, expect, it } from 'vitest';
import {
	backfillRows,
	cutoffFor,
	median,
	relativeDiffs
} from '../../../src/lib/server/prices/mtgjson.ts';

describe('cutoffFor', () => {
	it('our first date when earlier than OWN_HISTORY_SINCE', () =>
		expect(cutoffFor('2026-10-20')).toBe('2026-10-20'));
	it('never later than OWN_HISTORY_SINCE', () =>
		expect(cutoffFor('2026-11-02')).toBe('2026-10-28'));
	it('OWN_HISTORY_SINCE without our history', () => expect(cutoffFor(null)).toBe('2026-10-28'));
});

describe('backfillRows', () => {
	it('cents, only changes, only before the cutoff, normal and foil merged by date', () => {
		expect(
			backfillRows(
				{
					normal: { '2026-08-01': 1.2, '2026-08-02': 1.2, '2026-08-03': 1.25, '2026-10-28': 9 },
					foil: { '2026-08-02': 3 }
				},
				'2026-10-28'
			)
		).toEqual([
			{ date: '2026-08-01', trend: 120, trendFoil: null },
			{ date: '2026-08-02', trend: 120, trendFoil: 300 },
			{ date: '2026-08-03', trend: 125, trendFoil: 300 }
		]);
	});
	it('a missing day keeps the last value (no NULL row)', () => {
		expect(backfillRows({ normal: { '2026-08-01': 1, '2026-08-05': 1 } }, '2026-10-28')).toEqual([
			{ date: '2026-08-01', trend: 100, trendFoil: null }
		]);
	});
	it('zero or negative counts as no value', () => {
		expect(backfillRows({ normal: { '2026-08-01': 0, '2026-08-02': 2 } }, '2026-10-28')).toEqual([
			{ date: '2026-08-02', trend: 200, trendFoil: null }
		]);
	});
	it('nothing before the cutoff, nothing back', () =>
		expect(backfillRows({ normal: { '2026-10-29': 1 } }, '2026-10-28')).toEqual([]));
	it('dates come out sorted whatever the key order', () =>
		expect(
			backfillRows({ normal: { '2026-08-02': 2, '2026-08-01': 1 } }, '2026-10-28').map(
				(r) => r.date
			)
		).toEqual(['2026-08-01', '2026-08-02']));
});

describe('relativeDiffs and median', () => {
	it('|theirs - ours| / ours, skipping ours = 0', () =>
		expect(
			relativeDiffs([
				{ ours: 100, theirs: 105 },
				{ ours: 200, theirs: 180 },
				{ ours: 0, theirs: 5 }
			])
		).toEqual([0.05, 0.1]));
	it('median of odd and even lists, null when empty', () => {
		expect(median([3, 1, 2])).toBe(2);
		expect(median([1, 2, 3, 4])).toBe(2.5);
		expect(median([])).toBeNull();
	});
});
