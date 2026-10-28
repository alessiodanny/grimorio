import { describe, expect, it } from 'vitest';
import { missingCards, missingList } from '../../../src/lib/deck/missing.ts';
import { basic, card, entry } from './helpers.ts';

const bolt = card('Lightning Bolt', { priceCm: 1, priceCt: 1.5 });
const goyf = card('Tarmogoyf', { priceCm: 10, priceCt: null });
const ring = card('Sol Ring', { priceCm: null, priceCt: 2 });

describe('missingCards', () => {
	it('sums the boards, skips the maybeboard and basic lands, and prices the missing copies', () => {
		const missing = missingCards(
			[
				entry('main', 4, bolt),
				entry('side', 2, bolt),
				entry('main', 4, goyf),
				entry('commander', 1, ring),
				entry('maybe', 4, card('Maybe Card', { priceCm: 99 })),
				entry('main', 20, basic('Forest', 'G')),
				entry('main', 1, null, 'Gone Card')
			],
			{ [bolt.oracleId]: 3, [goyf.oracleId]: 4 }
		);
		expect(missing.rows).toEqual([
			{
				oracleId: bolt.oracleId,
				name: 'Lightning Bolt',
				needed: 6,
				owned: 3,
				missing: 3,
				priceCm: 1,
				priceCt: 1.5
			},
			{
				oracleId: ring.oracleId,
				name: 'Sol Ring',
				needed: 1,
				owned: 0,
				missing: 1,
				priceCm: null,
				priceCt: 2
			}
		]);
		expect(missing).toMatchObject({ copies: 4, cm: 3, ct: 6.5, missingPrice: 1 });
		expect(missingList(missing)).toBe('3 Lightning Bolt\n1 Sol Ring\n');
	});

	it('is empty when everything is owned', () => {
		const missing = missingCards([entry('main', 4, bolt)], { [bolt.oracleId]: 9 });
		expect(missing).toEqual({ rows: [], copies: 0, cm: 0, ct: 0, missingPrice: 0 });
		expect(missingList(missing)).toBe('');
	});
});
