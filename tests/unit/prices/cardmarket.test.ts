import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
	credibleLow,
	fetchPriceGuide,
	isOutlierLow,
	lowReferences,
	parsePriceGuide,
	PRICE_GUIDE_URL,
	toCents
} from '../../../src/lib/server/prices/cardmarket.ts';

const extract = JSON.parse(
	readFileSync(new URL('../../fixtures/prices/price_guide_extract.json', import.meta.url), 'utf8')
);

describe('toCents', () => {
	it('rounds half up despite binary floats, keeps null', () => {
		expect(toCents(0.075)).toBe(8);
		expect(toCents(1.005)).toBe(101);
		expect(toCents(12)).toBe(1200);
		expect(toCents(0)).toBe(0);
		expect(toCents(null)).toBeNull();
		expect(toCents(undefined)).toBeNull();
	});
});

const guide = {
	low: null,
	trend: null,
	avg30: null,
	lowFoil: null,
	trendFoil: null,
	avg30Foil: null
};

describe('lowReferences', () => {
	it('is the trend, else the 30-day average; a zero trend means no sales', () => {
		const both = { ...guide, trend: 120, avg30: 100, trendFoil: 0, avg30Foil: 500 };
		expect(lowReferences(both)).toEqual({ plain: 120, foil: 500 });
		expect(lowReferences({ ...both, trend: 0 })).toEqual({ plain: 100, foil: 500 });
		expect(lowReferences({ ...guide, trendFoil: 0, avg30Foil: 300 })).toEqual({
			plain: 300,
			foil: 300
		});
	});

	it('judges the foil low of a printing with no foil sales by the plain reference', () => {
		// fdc 163 Lightning Bolt is not printed in foil, yet it has a 1,000 € foil listing
		expect(lowReferences({ ...guide, low: 20, trend: 30, lowFoil: 100000 })).toEqual({
			plain: 30,
			foil: 30
		});
	});

	it('judges the plain low of a foil-only product by the foil reference', () => {
		// Ajani Goldmane SLD 745 on 2026-10-28
		const ajani = {
			low: 500000,
			trend: 0,
			avg30: null,
			lowFoil: 500000,
			trendFoil: 21220,
			avg30Foil: 21711
		};
		expect(lowReferences(ajani)).toEqual({ plain: 21220, foil: 21220 });
	});

	it('is null with no sales at all', () => {
		expect(lowReferences({ ...guide, low: 1500000, trend: 0 })).toEqual({
			plain: null,
			foil: null
		});
	});
});

describe('isOutlierLow and credibleLow', () => {
	it('drop a low more than 5 times the reference for the reference', () => {
		expect(isOutlierLow(501, 100)).toBe(true);
		expect(credibleLow(501, 100)).toBe(100);
		expect(isOutlierLow(500000, 21220)).toBe(true);
		expect(credibleLow(500000, 21220)).toBe(21220);
	});

	it('drop a low under a fifth of the reference for the reference', () => {
		// 5ED 77 Counterspell on 2026-10-29: one 3-cent listing, trend 1.43 €
		expect(isOutlierLow(3, 143)).toBe(true);
		expect(credibleLow(3, 143)).toBe(143);
		expect(isOutlierLow(19, 100)).toBe(true);
	});

	it('keep a low within 5 times the reference either way, or with no reference', () => {
		expect(isOutlierLow(500, 100)).toBe(false);
		expect(credibleLow(500, 100)).toBe(500);
		expect(credibleLow(80, 100)).toBe(80);
		expect(credibleLow(20, 100)).toBe(20);
		// bulk: a 2-cent low with a 6-cent trend is a real price
		expect(credibleLow(2, 6)).toBe(2);
		expect(credibleLow(1500000, null)).toBe(1500000);
		expect(credibleLow(null, 100)).toBeNull();
	});
});

describe('parsePriceGuide', () => {
	it('reads the real file shape into cents', () => {
		const { createdAt, prices } = parsePriceGuide(extract);
		expect(createdAt).toBe('2026-10-27T02:45:28+0100');
		expect(prices.find((p) => p.idProduct === 2)).toBeDefined();
		const odd = prices.find((p) => p.idProduct === 999002);
		expect(odd).toEqual({
			idProduct: 999002,
			low: 8,
			trend: 101,
			avg30: 1200,
			lowFoil: null,
			trendFoil: null,
			avg30Foil: null
		});
	});

	it('drops products without any price', () => {
		const { prices } = parsePriceGuide(extract);
		expect(prices.some((p) => p.idProduct === 999001)).toBe(false);
	});

	it('keeps the last entry of a repeated product and counts the repeats', () => {
		const { prices, duplicates } = parsePriceGuide(extract);
		const first = prices.filter((p) => p.idProduct === 1);
		expect(first).toHaveLength(1);
		expect(first[0].low).toBe(3); // the repeated entry has low 0.03
		expect(first[0].trendFoil).toBe(38);
		expect(duplicates).toBe(1);
	});

	it('rejects a file with the wrong shape', () => {
		expect(() => parsePriceGuide({ version: 1 })).toThrow(/priceGuides/);
		expect(() => parsePriceGuide({ priceGuides: [{ idProduct: 'x' }] })).toThrow(/idProduct/);
		expect(() => parsePriceGuide(null)).toThrow(/price guide/i);
	});
});

describe('fetchPriceGuide', () => {
	it('downloads the price guide of Magic', async () => {
		const urls: string[] = [];
		const fetchImpl = (async (url: string) => {
			urls.push(url);
			return new Response(JSON.stringify(extract));
		}) as typeof fetch;
		const { prices } = await fetchPriceGuide({ fetchImpl });
		expect(urls).toEqual([PRICE_GUIDE_URL]);
		expect(prices.length).toBeGreaterThan(20);
	});

	it('retries server errors three times, then fails', async () => {
		let calls = 0;
		const fetchImpl = (async () => {
			calls++;
			return new Response('down', { status: 503 });
		}) as unknown as typeof fetch;
		await expect(fetchPriceGuide({ fetchImpl, retryBaseMs: 1 })).rejects.toThrow(/503/);
		expect(calls).toBe(4);
	});

	it('does not retry a client error', async () => {
		let calls = 0;
		const fetchImpl = (async () => {
			calls++;
			return new Response('gone', { status: 404 });
		}) as unknown as typeof fetch;
		await expect(fetchPriceGuide({ fetchImpl, retryBaseMs: 1 })).rejects.toThrow(/404/);
		expect(calls).toBe(1);
	});
});
