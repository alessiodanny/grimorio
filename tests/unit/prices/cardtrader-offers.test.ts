import { describe, expect, it } from 'vitest';
import type { CtProduct } from '../../../src/lib/server/prices/cardtrader-client.ts';
import {
	conditionCode,
	EU_COUNTRIES,
	selectOffers
} from '../../../src/lib/server/prices/cardtrader-offers.ts';

let n = 0;
const offer = (over: Partial<CtProduct> = {}): CtProduct => ({
	blueprintId: 10,
	priceCents: 100,
	currency: 'EUR',
	quantity: 1,
	graded: false,
	onVacation: false,
	condition: 'Near Mint',
	language: 'it',
	foil: false,
	signed: false,
	altered: false,
	zero: false,
	seller: { id: ++n, username: `s${n}`, country: 'IT', pro: false },
	...over
});

const filter = { language: 'it', foil: false };

describe('conditionCode', () => {
	it('dalla condizione di CardTrader al codice salvato', () => {
		expect(
			['Mint', 'Near Mint', 'Slightly Played', 'Moderately Played', 'Played', 'Poor'].map(
				conditionCode
			)
		).toEqual([0, 1, 2, 3, 4, 5]);
		expect(conditionCode('')).toBeNull();
		expect(conditionCode(null)).toBeNull();
		expect(conditionCode('Excellent')).toBeNull();
	});
});

describe('EU_COUNTRIES', () => {
	it('i 27 paesi dell’Unione', () => {
		expect(EU_COUNTRIES.size).toBe(27);
		expect(EU_COUNTRIES.has('IT')).toBe(true);
		expect(EU_COUNTRIES.has('GB')).toBe(false);
		expect(EU_COUNTRIES.has('US')).toBe(false);
	});
});

describe('selectOffers', () => {
	it('tiene solo le offerte ammesse, dai venditori UE', () => {
		const ok = offer({ priceCents: 300 });
		const rows = selectOffers(
			[
				ok,
				offer({ currency: 'USD' }),
				offer({ quantity: 0 }),
				offer({ graded: true }),
				offer({ onVacation: true }),
				offer({ signed: true }),
				offer({ altered: true }),
				offer({ condition: '' }),
				offer({ language: 'en' }),
				offer({ foil: true }),
				offer({ seller: null }),
				offer({ seller: { id: 99, username: 'us', country: 'US', pro: true } })
			],
			filter
		);
		expect(rows).toEqual([{ seller: ok.seller, condition: 1, price: 300, quantity: 1 }]);
	});

	it('per fascia di condizione le più economiche: 8 Near Mint o meglio, 4 Slightly Played, 2 peggiori', () => {
		const products = [
			...Array.from({ length: 10 }, (_, i) =>
				offer({ priceCents: 500 - i, condition: i % 2 ? 'Mint' : 'Near Mint' })
			),
			...Array.from({ length: 6 }, (_, i) =>
				offer({ priceCents: 300 - i, condition: 'Slightly Played' })
			),
			...Array.from({ length: 3 }, (_, i) => offer({ priceCents: 100 - i, condition: 'Played' })),
			offer({ priceCents: 1, condition: 'Poor' })
		];
		const rows = selectOffers(products, filter);
		const count = (codes: number[]) => rows.filter((r) => codes.includes(r.condition)).length;
		expect(count([0, 1])).toBe(8);
		expect(count([2])).toBe(4);
		expect(count([3, 4, 5])).toBe(2);
		// the cheapest of each band
		expect(rows.filter((r) => r.condition <= 1).map((r) => r.price)).toEqual([
			491, 492, 493, 494, 495, 496, 497, 498
		]);
		expect(rows.filter((r) => r.condition >= 3).map((r) => r.price)).toEqual([1, 98]);
	});

	it('limita la quantità a quella che entra in uno smallint', () => {
		expect(selectOffers([offer({ quantity: 100_000 })], filter)[0].quantity).toBe(32_767);
	});
});
