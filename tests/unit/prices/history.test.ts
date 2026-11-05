import { describe, expect, it } from 'vitest';
import {
	addDays,
	compactSteps,
	daysBetween,
	importedNote,
	percentOf,
	priceTrendOf,
	sampleDaily,
	trendOf,
	valueAt,
	type Step
} from '../../../src/lib/prices/history.ts';

const steps: Step[] = [
	{ date: '2026-09-01', value: 100 },
	{ date: '2026-09-20', value: 120 },
	{ date: '2026-10-05', value: null },
	{ date: '2026-10-10', value: 130 }
];

describe('dates', () => {
	it('adds days across months and counts the days between', () => {
		expect(addDays('2026-10-29', 3)).toBe('2026-11-01');
		expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
		expect(daysBetween('2026-09-30', '2026-10-29')).toBe(29);
	});
});

describe('compactSteps', () => {
	it('sorts by date and drops the steps that repeat the value', () => {
		expect(
			compactSteps([
				{ date: '2026-10-03', value: 5 },
				{ date: '2026-10-01', value: 5 },
				{ date: '2026-10-02', value: 5 },
				{ date: '2026-10-04', value: 6 }
			])
		).toEqual([
			{ date: '2026-10-01', value: 5 },
			{ date: '2026-10-04', value: 6 }
		]);
	});
});

describe('valueAt and sampleDaily', () => {
	it('hold the last value until it changes; nothing before the first step', () => {
		expect(valueAt(steps, '2026-08-31')).toBeUndefined();
		expect(valueAt(steps, '2026-09-01')).toBe(100);
		expect(valueAt(steps, '2026-09-19')).toBe(100);
		expect(valueAt(steps, '2026-10-07')).toBeNull();
		expect(valueAt(steps, '2026-10-29')).toBe(130);
		expect(sampleDaily(steps, '2026-08-31', '2026-09-02')).toEqual([null, 100, 100]);
		expect(sampleDaily(steps, '2026-10-04', '2026-10-11')).toEqual([
			120,
			null,
			null,
			null,
			null,
			null,
			130,
			130
		]);
	});
});

describe('trendOf', () => {
	it('compares today with 30 days earlier', () => {
		// 2026-09-29: 120 → 130
		expect(trendOf(steps, '2026-10-29')).toEqual({
			direction: 'flat',
			change: 10 / 120,
			days: 30
		});
		expect(trendOf(steps, '2026-10-10')?.direction).toBe('up'); // 100 → 130
	});

	it('goes down past -10%', () => {
		const falling = [
			{ date: '2026-09-01', value: 1000 },
			{ date: '2026-10-20', value: 850 }
		];
		expect(trendOf(falling, '2026-10-29')).toMatchObject({ direction: 'down', days: 30 });
	});

	it('uses the first value of a history shorter than 30 days, from 7 days on', () => {
		const short = [
			{ date: '2026-10-20', value: 200 },
			{ date: '2026-10-25', value: 260 }
		];
		expect(trendOf(short, '2026-10-29')).toEqual({ direction: 'up', change: 0.3, days: 9 });
		expect(trendOf(short, '2026-10-26')).toBeNull();
	});

	it('is null without a price today or nothing to compare', () => {
		expect(trendOf(steps, '2026-10-06')).toBeNull();
		expect(trendOf([], '2026-10-29')).toBeNull();
		expect(
			trendOf(
				[
					{ date: '2026-09-01', value: 0 },
					{ date: '2026-10-01', value: 5 }
				],
				'2026-10-29'
			)
		).toBeNull();
	});
});

describe('importedNote', () => {
	const steps = [
		{ date: '2026-08-01', value: 100 },
		{ date: '2026-10-28', value: 120 }
	];
	it('the date when the chart shows imported days', () =>
		expect(importedNote(steps, '2026-08-07')).toBe('2026-10-28'));
	it('null when the chart starts on or after it', () =>
		expect(importedNote(steps, '2026-10-28')).toBeNull());
	it('null without Cardmarket values before it', () =>
		expect(importedNote([{ date: '2026-10-28', value: 120 }], '2026-08-07')).toBeNull());
	it('null without a start', () => expect(importedNote(steps, null)).toBeNull());
});

describe('priceTrendOf', () => {
	const up = [
		{ date: '2026-09-01', value: 100 },
		{ date: '2026-10-20', value: 120 }
	];
	const down = [
		{ date: '2026-09-01', value: 100 },
		{ date: '2026-10-20', value: 80 }
	];
	it('Cardmarket first', () =>
		expect(priceTrendOf(up, down, '2026-10-30')).toMatchObject({
			direction: 'up',
			source: 'cardmarket'
		}));
	it('CardTrader when Cardmarket has no trend', () =>
		expect(priceTrendOf([], down, '2026-10-30')).toMatchObject({
			direction: 'down',
			source: 'cardtrader'
		}));
	it('null when neither has one', () => expect(priceTrendOf([], [], '2026-10-30')).toBeNull());
});

describe('percentOf', () => {
	it('whole percent without sign, halves rounded up like Math.round', () => {
		expect(percentOf(0.125)).toBe(13);
		expect(percentOf(-0.125)).toBe(12);
		expect(percentOf(-0.084)).toBe(8);
	});
});
