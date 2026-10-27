import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
	fetchPriceGuide,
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
