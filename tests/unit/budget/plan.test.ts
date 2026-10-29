import { describe, expect, it } from 'vitest';
import { proposal, spendWith, type PlanRow } from '../../../src/lib/budget/plan.ts';

const row = (
	key: string,
	price: number,
	alternatives: Array<[string, number, number]>,
	toBuy = 1
): PlanRow => ({
	key,
	toBuy,
	price,
	alternatives: alternatives.map(([k, p, score]) => ({ key: k, price: p, score }))
});

// 100 € of replaceable cards plus 10 € of the rest
const rows = [
	row('tutor', 3000, [['cheap-tutor', 30, 0.8]]),
	row('counter', 3000, [
		['counterspell', 25, 0.7],
		['cancel', 2, 0.6]
	]),
	row('draw', 2000, [['remora', 600, 0.6]]),
	row('ramp', 1000, [['cultivate', 50, 0.4]], 2)
];
const fixed = 1000;

describe('spendWith', () => {
	it('adds the chosen alternatives, the other cards and the fixed part', () => {
		expect(spendWith(rows, new Map(), fixed)).toBe(11000);
		expect(spendWith(rows, new Map([['ramp', 'cultivate']]), fixed)).toBe(11000 - 2 * 950);
		// an unknown choice keeps the card
		expect(spendWith(rows, new Map([['ramp', 'nope']]), fixed)).toBe(11000);
	});
});

describe('proposal', () => {
	it('replaces as little as the cap needs, best saving per distance first', () => {
		const p = proposal(rows, fixed, 8500);
		expect([...p.chosen]).toEqual([['tutor', 'cheap-tutor']]);
		expect(p.after).toBe(11000 - 2970);
		expect(p.reached).toBe(true);
	});

	it('goes on until the cap, then gives back what is not needed', () => {
		const p = proposal(rows, fixed, 5100);
		expect(new Map(p.chosen)).toEqual(
			new Map([
				['tutor', 'cheap-tutor'],
				['counter', 'counterspell']
			])
		);
		expect(p.after).toBe(11000 - 2970 - 2975);
		expect(p.reached).toBe(true);
	});

	it('everything, when the cap cannot be reached', () => {
		const p = proposal(rows, fixed, 100);
		expect(p.chosen.size).toBe(4);
		expect(p.reached).toBe(false);
	});

	it('nothing when the deck is already within the cap', () => {
		expect(proposal(rows, fixed, 20000)).toEqual({
			chosen: new Map(),
			after: 11000,
			reached: true
		});
	});

	it('never proposes the same alternative twice', () => {
		const twins = [
			row('a', 1000, [['shared', 10, 0.9]]),
			row('b', 900, [
				['shared', 10, 0.9],
				['other', 20, 0.5]
			])
		];
		const p = proposal(twins, 0, 0);
		expect(new Map(p.chosen)).toEqual(
			new Map([
				['a', 'shared'],
				['b', 'other']
			])
		);
	});
});
