import { describe, expect, it } from 'vitest';
import {
	foilChoices,
	nextAlert,
	parseEuroCents,
	parsePercent,
	thresholdMet,
	wishPrice
} from '../../../src/lib/wishlist/rules.ts';
import type { PriceTrend } from '../../../src/lib/prices/history.ts';
import { makeCard, makePrinting } from '../query/fixtures.ts';

const trend: PriceTrend = { change: 0.2, days: 30, source: 'cardmarket' };
const en = makePrinting({
	lang: 'en',
	ct: 3,
	ctNonfoil: 3,
	trendPrice: 3.5,
	trendPriceNonfoil: 3.5,
	priceTrend: trend,
	finishes: ['nonfoil']
});
const enFoil = makePrinting({ lang: 'en', ctFoil: 2, trendPriceFoil: 2.2, finishes: ['foil'] });
const it_ = makePrinting({
	lang: 'it',
	ct: 1,
	ctNonfoil: 1,
	trendPrice: 1.4,
	trendPriceNonfoil: 1.4,
	priceTrend: trend,
	finishes: ['nonfoil', 'foil']
});
const digital = makePrinting({ lang: 'en', ct: 0.5, ctNonfoil: 0.5, digital: true });
// memorabilia (gold borders, square corners): hidden in the index, never «any printing»
const gold = makePrinting({ lang: 'en', ct: 0.4, ctNonfoil: 0.4, hidden: true });
const card = makeCard({ printings: [en, enFoil, it_, digital, gold] });

describe('wishPrice', () => {
	it('any printing: the cheapest English paper printing of that finish, no trend sign', () => {
		expect(wishPrice(card, null, false)).toMatchObject({ ct: 3, cmTrend: 3.5, trend: null });
		expect(wishPrice(card, null, false).printing?.id).toBe(en.id);
		expect(wishPrice(card, null, true)).toMatchObject({ ct: 2, cmTrend: 2.2, trend: null });
	});

	it('this printing: its own price, in its language, with the trend of its Cardmarket price', () => {
		expect(wishPrice(card, it_.id, false)).toMatchObject({ ct: 1, cmTrend: 1.4, trend });
	});

	it('without a CardTrader price: the Cardmarket trend as a reference', () => {
		const bare = makePrinting({ lang: 'en', trendPrice: 4.1, trendPriceNonfoil: 4.1 });
		const other = makeCard({ printings: [bare] });
		expect(wishPrice(other, null, false)).toMatchObject({ ct: null, cmTrend: 4.1 });
		expect(wishPrice(other, bare.id, false)).toMatchObject({ ct: null, cmTrend: 4.1 });
	});

	it('plain means plain: a printing with only foil listings has no plain price, nor a plain trend', () => {
		const onlyFoil = makePrinting({
			lang: 'en',
			ct: 20, // the index's «plain, else foil»
			ctFoil: 20,
			ctNonfoil: null,
			trendPrice: 25,
			trendPriceFoil: 25,
			trendPriceNonfoil: null,
			priceTrend: trend,
			finishes: ['nonfoil', 'foil']
		});
		const other = makeCard({ printings: [onlyFoil] });
		expect(wishPrice(other, onlyFoil.id, false)).toMatchObject({
			ct: null,
			cmTrend: null,
			trend: null
		});
		expect(wishPrice(other, null, false)).toMatchObject({ ct: null, cmTrend: null });
		expect(wishPrice(other, onlyFoil.id, true)).toMatchObject({ ct: 20, cmTrend: 25 });
	});

	it('a printing that is not of the card: no price', () => {
		expect(wishPrice(card, 'nope', false)).toEqual({
			ct: null,
			cmTrend: null,
			trend: null,
			printing: null
		});
	});
});

describe('foilChoices', () => {
	it('only the finishes that exist; etched counts as foil', () => {
		expect(foilChoices(card, enFoil.id)).toEqual({ nonfoil: false, foil: true });
		expect(foilChoices(card, null)).toEqual({ nonfoil: true, foil: true });
		const etched = makePrinting({ finishes: ['etched'] });
		expect(foilChoices(makeCard({ printings: [etched] }), etched.id)).toEqual({
			nonfoil: false,
			foil: true
		});
		// any printing looks at the English ones only
		const onlyItFoil = makeCard({
			printings: [
				makePrinting({ lang: 'en', finishes: ['nonfoil'] }),
				makePrinting({ lang: 'it', finishes: ['foil'] })
			]
		});
		expect(foilChoices(onlyItFoil, null)).toEqual({ nonfoil: true, foil: false });
	});
});

describe('thresholdMet', () => {
	it('below X €: strictly below', () => {
		const below = { belowCents: 500, dropPercent: null, baseCents: null };
		expect(thresholdMet(below, 499)).toBe(true);
		expect(thresholdMet(below, 500)).toBe(false);
	});

	it('a drop of exactly Y% fires (no floating-point rounding)', () => {
		expect(thresholdMet({ belowCents: null, dropPercent: 80, baseCents: 500 }, 100)).toBe(true);
		expect(thresholdMet({ belowCents: null, dropPercent: 30, baseCents: 1000 }, 700)).toBe(true);
	});

	it('a drop of Y% from the base', () => {
		const drop = { belowCents: null, dropPercent: 20, baseCents: 1000 };
		expect(thresholdMet(drop, 800)).toBe(true);
		expect(thresholdMet(drop, 801)).toBe(false);
		expect(thresholdMet({ ...drop, baseCents: null }, 1)).toBe(false);
	});

	it('both: either is enough; none: never', () => {
		expect(thresholdMet({ belowCents: 100, dropPercent: 20, baseCents: 1000 }, 700)).toBe(true);
		expect(thresholdMet({ belowCents: null, dropPercent: null, baseCents: 1000 }, 1)).toBe(false);
	});
});

describe('nextAlert', () => {
	const row = { triggered: false, baseCents: 1000, belowCents: 500, dropPercent: null };

	it('fires once while the condition stays true', () => {
		const first = nextAlert(row, 400);
		expect(first).toEqual({ triggered: true, fires: true, baseCents: 1000 });
		expect(nextAlert({ ...row, ...first }, 300)).toEqual({
			triggered: true,
			fires: false,
			baseCents: 1000
		});
	});

	it('arms again when the condition turns false', () => {
		const back = nextAlert({ ...row, triggered: true }, 700);
		expect(back).toEqual({ triggered: false, fires: false, baseCents: 1000 });
		expect(nextAlert({ ...row, ...back }, 400).fires).toBe(true);
	});

	it('the first price after adding becomes the base; the drop does not fire that night', () => {
		const drop = { triggered: false, baseCents: null, belowCents: null, dropPercent: 10 };
		expect(nextAlert(drop, 100)).toEqual({ triggered: false, fires: false, baseCents: 100 });
		// «below» can fire on that same night
		expect(nextAlert({ ...drop, belowCents: 200 }, 100)).toEqual({
			triggered: true,
			fires: true,
			baseCents: 100
		});
	});

	it('without a price nothing changes', () => {
		expect(nextAlert({ ...row, triggered: true }, null)).toEqual({
			triggered: true,
			fires: false,
			baseCents: 1000
		});
	});
});

describe('parseEuroCents and parsePercent', () => {
	it('euros with a comma or a dot; empty is no threshold', () => {
		expect(parseEuroCents('4,50')).toBe(450);
		expect(parseEuroCents('4.5')).toBe(450);
		expect(parseEuroCents(' 12 ')).toBe(1200);
		expect(parseEuroCents('')).toBe(null);
		for (const bad of ['0', '-1', 'abc', '100001', '4,555'])
			expect(parseEuroCents(bad), bad).toBe('invalid');
	});

	it('whole percentages from 1 to 90', () => {
		expect(parsePercent('20')).toBe(20);
		expect(parsePercent('')).toBe(null);
		for (const bad of ['0', '91', '12.5', 'x']) expect(parsePercent(bad), bad).toBe('invalid');
	});
});
