import { describe, expect, it } from 'vitest';
import { costOf, payWith } from '../../../../src/lib/deck/trial/pay.ts';
import type { ManaColor } from '../../../../src/lib/deck/types.ts';

describe('costOf', () => {
	it('splits generic mana and coloured symbols', () => {
		expect(costOf({ '2': 1, G: 2 })).toEqual({ generic: 2, pips: [['G'], ['G']] });
		expect(costOf({ 'W/U': 1 })).toEqual({ generic: 0, pips: [['W', 'U']] });
		expect(costOf({ '2/W': 1 })).toEqual({ generic: 0, pips: [['W']] });
		expect(costOf({ C: 1 })).toEqual({ generic: 0, pips: [['C']] });
		expect(costOf({})).toEqual({ generic: 0, pips: [] });
	});

	it('Phyrexian and snow mana are generic; X is 0', () => {
		expect(costOf({ 'B/P': 1, '1': 1 })).toEqual({ generic: 2, pips: [] });
		expect(costOf({ 'G/U/P': 1 })).toEqual({ generic: 1, pips: [] });
		expect(costOf({ S: 2 })).toEqual({ generic: 2, pips: [] });
		expect(costOf({ X: 1, R: 1 })).toEqual({ generic: 0, pips: [['R']] });
		expect(costOf({ X: 2, Y: 1, Z: 1 })).toEqual({ generic: 0, pips: [] });
	});
});

describe('payWith', () => {
	const pay = (symbols: Record<string, number>, units: ManaColor[][]) => {
		const used = units.map(() => false);
		return { ok: payWith(costOf(symbols), units, used), used };
	};

	it('pays coloured symbols with sources of the right colours, whatever their order', () => {
		expect(pay({ G: 2 }, [['G'], ['G', 'U']]).ok).toBe(true);
		expect(pay({ G: 1, U: 1 }, [['G', 'U'], ['G']])).toEqual({ ok: true, used: [true, true] });
		expect(pay({ G: 1, U: 1 }, [['G'], ['G', 'U'], ['R']])).toEqual({
			ok: true,
			used: [true, true, false]
		});
	});

	it('leaves the sources untouched when it cannot pay', () => {
		expect(pay({ W: 1 }, [['C'], ['C']])).toEqual({ ok: false, used: [false, false] });
		expect(pay({ R: 1, '2': 1 }, [['R'], ['G']])).toEqual({ ok: false, used: [false, false] });
	});

	it('{C} only from colourless sources; generic from anything', () => {
		expect(pay({ C: 1 }, [['G']]).ok).toBe(false);
		expect(pay({ C: 1 }, [['C']]).ok).toBe(true);
		expect(pay({ '2': 1 }, [['C'], ['R']]).ok).toBe(true);
	});

	it('Phyrexian mana with any source; an empty cost always', () => {
		expect(pay({ 'B/P': 1 }, [['R']]).ok).toBe(true);
		expect(pay({}, []).ok).toBe(true);
		expect(pay({ X: 1 }, []).ok).toBe(true);
	});

	it('finds a way to pay when the first choice would block another symbol', () => {
		// {W} must not take the W/U land: only it can pay {U}
		expect(
			pay({ W: 1, U: 1 }, [
				['W', 'U'],
				['W', 'B']
			])
		).toEqual({ ok: true, used: [true, true] });
		expect(pay({ W: 1, U: 1, '1': 1 }, [['W', 'U'], ['W', 'B'], ['C']]).ok).toBe(true);
		expect(
			pay({ 'W/U': 1, W: 1 }, [
				['U', 'B'],
				['W', 'R']
			]).ok
		).toBe(true);
	});

	it('skips the sources already spent this turn', () => {
		const units: ManaColor[][] = [['G'], ['G']];
		const used = [true, false];
		expect(payWith(costOf({ G: 2 }), units, used)).toBe(false);
		expect(used).toEqual([true, false]);
		expect(payWith(costOf({ G: 1 }), units, used)).toBe(true);
		expect(used).toEqual([true, true]);
	});
});
