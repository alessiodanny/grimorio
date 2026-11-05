import { describe, expect, it } from 'vitest';
import {
	changeLabel,
	valuePeriods,
	type ItemSeries
} from '../../../src/lib/collection/value-history.ts';
import { addDays } from '../../../src/lib/prices/history.ts';

const TO = '2026-11-05';
const DAYS = Array.from({ length: 365 }, (_, i) => addDays(TO, i - 364));
const FIRST = DAYS[0];

/** A series flat at `before` and `after` from `from` days before the end (cents). */
function series(before: number | null, after: number | null, from = 10): Array<number | null> {
	return DAYS.map((_, i) => (i < DAYS.length - from ? before : after));
}

function item(key: string, quantity: number, daily: Array<number | null>): ItemSeries {
	return { key, name: key, set: 'tst', cn: key, finish: 'nonfoil', quantity, daily };
}

describe('valuePeriods', () => {
	it('sums quantity × price per day, only over the rows priced every day', () => {
		const out = valuePeriods(
			[
				item('a', 2, series(100, 150)),
				item('b', 1, series(500, 400)),
				item('new', 3, series(null, 999, 5)) // priced only in the last 5 days
			],
			DAYS,
			FIRST
		)[30];
		expect(out.days).toHaveLength(30);
		expect(out.days.at(-1)).toBe(TO);
		expect(out.market[0]).toBe(2 * 100 + 500);
		expect(out.market.at(-1)).toBe(2 * 150 + 400);
		expect(out.counted).toBe(3);
		expect(out.total).toBe(6);
		expect(out.change).toBeCloseTo(0);
	});

	it('the change of the market line over the period', () => {
		const out = valuePeriods([item('a', 1, series(100, 120))], DAYS, FIRST)[90];
		expect(out.change).toBeCloseTo(0.2);
	});

	it('movers in euros: a cheap card doubling ranks below a dear one losing 15%', () => {
		const out = valuePeriods(
			[
				item('cheap', 1, series(20, 40)),
				item('dear', 1, series(5000, 4250)),
				item('mid', 1, series(1000, 1100)),
				item('flat', 1, series(300, 300))
			],
			DAYS,
			FIRST
		)[30];
		expect(out.up.map((m) => [m.key, m.delta])).toEqual([
			['mid', 100],
			['cheap', 20]
		]);
		expect(out.down.map((m) => [m.key, m.delta])).toEqual([['dear', -750]]);
	});

	it('at most 5 movers each way, quantity counted', () => {
		const items = Array.from({ length: 7 }, (_, i) => item(`u${i}`, i + 1, series(100, 110)));
		const out = valuePeriods(items, DAYS, FIRST)[30];
		expect(out.up.map((m) => m.key)).toEqual(['u6', 'u5', 'u4', 'u3', 'u2']);
		expect(out.up[0].delta).toBe(70);
		expect(out.down).toEqual([]);
	});

	it('a period longer than the history starts on its first day', () => {
		const firstHistoryDay = addDays(TO, -89);
		const daily = DAYS.map((d) => (d < firstHistoryDay ? null : 100));
		const out = valuePeriods([item('a', 1, daily)], DAYS, firstHistoryDay)[365];
		expect(out.from).toBe(firstHistoryDay);
		expect(out.days).toHaveLength(90);
		expect(out.counted).toBe(1);
	});

	it('nothing counted: no change, no movers', () => {
		const out = valuePeriods([item('x', 1, series(null, null))], DAYS, FIRST)[30];
		expect(out).toMatchObject({ counted: 0, total: 1, change: null, up: [], down: [] });
		expect(valuePeriods([], DAYS, FIRST)[90]).toMatchObject({ counted: 0, total: 0, change: null });
	});

	it('a period of a single day has no change', () => {
		const out = valuePeriods([item('a', 1, series(100, 100))], DAYS, TO)[30];
		expect(out.days).toEqual([TO]);
		expect(out.change).toBeNull();
	});
});

describe('changeLabel', () => {
	it('arrow and signed whole percent, a change that rounds to 0 is flat', () => {
		expect(changeLabel(0.2)).toBe('▲ +20%');
		expect(changeLabel(-0.125)).toBe('▼ −12%');
		expect(changeLabel(0.003)).toBe('→ 0%');
		expect(changeLabel(0)).toBe('→ 0%');
	});
});
