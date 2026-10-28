import { describe, expect, it } from 'vitest';
import { deckStats, pipsOf } from '../../../src/lib/deck/stats.ts';
import { basic, card, entry } from './helpers.ts';

const bolt = card('Lightning Bolt', {
	types: ['instant'],
	manaCost: '{R}',
	manaSymbols: { R: 1 },
	cmc: 1,
	identity: 'R',
	priceCm: 1.5,
	priceCt: 1.2
});
const goyf = card('Tarmogoyf', {
	types: ['creature'],
	manaCost: '{1}{G}',
	manaSymbols: { '1': 1, G: 1 },
	cmc: 2,
	identity: 'G',
	priceCm: 10,
	priceCt: null
});
const hybrid = card('Kitchen Finks', {
	manaCost: '{1}{G/W}{G/W}',
	manaSymbols: { '1': 1, 'G/W': 2 },
	cmc: 3,
	identity: 'GW',
	priceCm: 0.5,
	priceCt: 0.4
});
const emrakul = card('Emrakul', {
	manaCost: '{15}',
	manaSymbols: { '15': 1 },
	cmc: 15,
	priceCm: 20,
	priceCt: 18
});
const mutavault = card('Mutavault', {
	types: ['land'],
	manaCost: '',
	manaSymbols: {},
	cmc: 0,
	producedMana: ['C'],
	priceCm: 5,
	priceCt: 5
});

describe('pipsOf', () => {
	it('counts coloured symbols, hybrid for each colour, Phyrexian for its own', () => {
		expect(pipsOf({ '2': 1, R: 2, 'G/U': 1, 'W/P': 1, '2/B': 1, C: 1, X: 1 })).toEqual({
			R: 2,
			G: 1,
			U: 1,
			W: 1,
			B: 1,
			C: 1
		});
	});
});

describe('deckStats', () => {
	const stats = deckStats([
		entry('main', 4, bolt),
		entry('main', 4, goyf),
		entry('main', 2, hybrid),
		entry('main', 1, emrakul),
		entry('main', 10, basic('Forest', 'G')),
		entry('main', 4, mutavault),
		entry('side', 3, bolt),
		entry('maybe', 4, emrakul),
		entry('main', 2, null, 'Vanished Card')
	]);

	it('counts copies per board and the cards no longer known', () => {
		expect(stats.counts).toEqual({ commander: 0, main: 27, side: 3, maybe: 4 });
		expect(stats.unknown).toBe(2);
	});

	it('builds the curve of main and commander without lands, 7+ in the last column', () => {
		expect(stats.curve.map((c) => c.permanents + c.spells)).toEqual([0, 4, 4, 2, 0, 0, 0, 1]);
		expect(stats.curve[1]).toEqual({ permanents: 0, spells: 4 });
		expect(stats.curve[2]).toEqual({ permanents: 4, spells: 0 });
	});

	it('counts pips and land sources of the main deck only', () => {
		expect(stats.pips).toEqual({ W: 4, U: 0, B: 0, R: 4, G: 8, C: 0 });
		expect(stats.landSources).toEqual({ W: 0, U: 0, B: 0, R: 0, G: 10, C: 4 });
	});

	it('counts types and the identity of main and sideboard', () => {
		expect(stats.types).toMatchObject({ creature: 7, instant: 4, land: 14, sorcery: 0 });
		expect(stats.identity).toBe('WRG');
	});

	it('totals the price of main and sideboard, counting copies without a price', () => {
		// cm: bolt 7×1.5 + goyf 4×10 + finks 2×0.5 + emrakul 20 + mutavault 4×5; ct: goyf has none
		// (8.4 + 0.8 + 18 + 20); forests have no price at all
		expect(stats.price).toEqual({ cm: 91.5, ct: 47.2, missingCm: 10, missingCt: 14 });
	});

	it('counts the commander like the main deck', () => {
		const atraxa = card('Atraxa', {
			cmc: 4,
			identity: 'WUBG',
			manaSymbols: { G: 1, W: 1, U: 1, B: 1 }
		});
		const s = deckStats([entry('commander', 1, atraxa)]);
		expect(s.counts.commander).toBe(1);
		expect(s.curve[4].permanents).toBe(1);
		expect(s.identity).toBe('WUBG');
	});
});
