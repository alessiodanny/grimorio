import { describe, expect, it } from 'vitest';
import { collectionTotals, itemValue } from '../../../src/lib/server/collection/value.ts';
import type { PriceMap } from '../../../src/lib/server/index/build.ts';
import { buildMiniIndex } from '../search/mini-index.ts';

const plain = buildMiniIndex();
const card = (name: string) => plain.cards.find((c) => c.name === name)!;
const bolt = card('Lightning Bolt');
const [first, second] = bolt.printings.filter((p) => p.lang === 'en');
const italian = bolt.printings.find((p) => p.lang === 'it')!;
const sameAsItalian = bolt.printings.filter(
	(p) => p.set === italian.set && p.cn === italian.cn && p.id !== italian.id
);

const prices: PriceMap = new Map([
	[first.id, { eur: null, usd: null, cm: 1, ct: 1.5, cmFoil: 4, ctFoil: 5 }],
	[second.id, { eur: null, usd: null, cm: 2, ct: null }],
	...sameAsItalian.map(
		(p, i) => [p.id, { eur: null, usd: null, cm: 3, ct: 0.5 + i, ctFoil: 7 }] as const
	)
]);
const index = buildMiniIndex(prices);
const key = (
	printingId: string,
	finish: 'nonfoil' | 'foil' | 'etched' = 'nonfoil',
	lang = 'en'
) => ({
	oracleId: bolt.oracleId,
	printingId,
	finish,
	lang,
	condition: 'NM' as const
});

describe('itemValue', () => {
	it('takes the price of the finish', () => {
		expect(itemValue(index, key(first.id))).toEqual({ cm: 1, ct: 1.5 });
		expect(itemValue(index, key(first.id, 'foil'))).toEqual({ cm: 4, ct: 5 });
		expect(itemValue(index, key(first.id, 'etched'))).toEqual({ cm: 4, ct: 5 });
	});

	it('looks for a CardTrader price in the other languages of the same set and number', () => {
		expect(itemValue(index, key(italian.id, 'nonfoil', 'it')).ct).toBe(
			sameAsItalian.length ? 0.5 : null
		);
		expect(itemValue(index, key(second.id)).ct).toBe(null);
	});

	it('has no price for cards no longer in the index', () => {
		expect(
			itemValue(index, { ...key(first.id), oracleId: '00000000-0000-4000-8000-000000000000' })
		).toEqual({
			cm: null,
			ct: null
		});
	});
});

describe('collectionTotals', () => {
	it('sums copies, cards and value, counting copies without a price', () => {
		const ring = card('Sol Ring');
		const totals = collectionTotals(index, [
			{ ...key(first.id), quantity: 2 },
			{ ...key(first.id, 'foil'), quantity: 1 },
			{
				oracleId: ring.oracleId,
				printingId: ring.printings[0].id,
				finish: 'nonfoil',
				lang: 'en',
				condition: 'NM',
				quantity: 3
			}
		]);
		expect(totals).toEqual({ copies: 6, cards: 2, cm: 6, ct: 8, missingPrice: 3 });
	});
});
