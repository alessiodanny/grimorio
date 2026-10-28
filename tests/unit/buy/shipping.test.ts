import { describe, expect, it } from 'vitest';
import { parcelGrams, parseShippingMethods, shippingFor } from '#lib/buy/shipping.ts';
import type { ShippingMethod } from '#lib/buy/types.ts';

const method = (over: Partial<ShippingMethod> & Pick<ShippingMethod, 'id'>): ShippingMethod => ({
	name: `m${over.id}`,
	tracked: false,
	days: null,
	freeQuantity: null,
	freePrice: null,
	maxSubtotal: null,
	costs: [{ from: 14, to: 100, price: 200 }],
	...over
});

describe('parcelGrams', () => {
	it('12 g di busta più 2 g a carta', () => {
		expect(parcelGrams(1)).toBe(14);
		expect(parcelGrams(10)).toBe(32);
	});
});

describe('shippingFor', () => {
	const opts = { trackedOnly: false };

	it('prende la fascia che contiene il peso, anche con le fasce in disordine', () => {
		const m = method({
			id: 1,
			costs: [
				{ from: 51, to: 500, price: 399 },
				{ from: 14, to: 20, price: 155 },
				{ from: 21, to: 50, price: 199 }
			]
		});
		expect(shippingFor([m], 1, 100, opts)?.cost).toBe(155); // 14 g
		expect(shippingFor([m], 5, 100, opts)?.cost).toBe(199); // 22 g
		expect(shippingFor([m], 30, 100, opts)?.cost).toBe(399); // 72 g
	});

	it('sceglie il metodo ammesso più economico', () => {
		const cheap = method({ id: 1, costs: [{ from: 14, to: 100, price: 150 }] });
		const dear = method({ id: 2, costs: [{ from: 14, to: 100, price: 900 }] });
		const result = shippingFor([dear, cheap], 2, 1000, opts);
		expect(result?.method.id).toBe(1);
		expect(result?.cost).toBe(150);
	});

	it('esclude i metodi oltre il subtotale massimo', () => {
		const letter = method({ id: 1, maxSubtotal: 2500, costs: [{ from: 14, to: 100, price: 150 }] });
		const parcel = method({ id: 2, costs: [{ from: 14, to: 5000, price: 999 }] });
		expect(shippingFor([letter, parcel], 2, 2500, opts)?.method.id).toBe(1);
		expect(shippingFor([letter, parcel], 2, 2501, opts)?.method.id).toBe(2);
	});

	it('esclude i metodi senza una fascia per il peso', () => {
		const letter = method({ id: 1, costs: [{ from: 14, to: 20, price: 150 }] });
		expect(shippingFor([letter], 4, 100, opts)?.cost).toBe(150); // 20 g: ancora dentro
		expect(shippingFor([letter], 5, 100, opts)).toBeNull(); // 22 g
	});

	it('spedizione gratuita sopra la soglia di copie o di subtotale', () => {
		const byCopies = method({
			id: 1,
			freeQuantity: 10,
			costs: [{ from: 14, to: 500, price: 300 }]
		});
		expect(shippingFor([byCopies], 9, 100, opts)?.cost).toBe(300);
		expect(shippingFor([byCopies], 10, 100, opts)?.cost).toBe(0);
		const byPrice = method({ id: 2, freePrice: 5000, costs: [{ from: 14, to: 500, price: 300 }] });
		expect(shippingFor([byPrice], 1, 4999, opts)?.cost).toBe(300);
		expect(shippingFor([byPrice], 1, 5000, opts)?.cost).toBe(0);
	});

	it('con «solo tracciate» ignora le altre', () => {
		const letter = method({ id: 1, costs: [{ from: 14, to: 100, price: 150 }] });
		const tracked = method({ id: 2, tracked: true, costs: [{ from: 14, to: 100, price: 700 }] });
		expect(shippingFor([letter, tracked], 1, 100, { trackedOnly: true })?.method.id).toBe(2);
		expect(shippingFor([letter], 1, 100, { trackedOnly: true })).toBeNull();
	});

	it('nessun metodo: null', () => {
		expect(shippingFor([], 1, 100, opts)).toBeNull();
	});
});

describe('parseShippingMethods', () => {
	it('legge la risposta di CardTrader', () => {
		const [m] = parseShippingMethods([
			{
				id: 19045,
				name: 'Posta Raccomandata 1',
				min_estimate_shipping_days: 1,
				max_estimate_shipping_days: 2,
				parcel: false,
				tracked: true,
				free_shipping_threshold_quantity: null,
				free_shipping_threshold_price: { cents: 5000, currency: 'EUR' },
				max_cart_subtotal_price: { cents: 120000, currency: 'EUR' },
				shipping_method_costs: [
					{ from_grams: 14, to_grams: 100, price: { cents: 1100, currency: 'EUR' } },
					{ from_grams: 101, to_grams: 350, price: { cents: 1310, currency: 'EUR' } }
				]
			}
		]);
		expect(m).toEqual({
			id: 19045,
			name: 'Posta Raccomandata 1',
			tracked: true,
			days: [1, 2],
			freeQuantity: null,
			freePrice: 5000,
			maxSubtotal: 120000,
			costs: [
				{ from: 14, to: 100, price: 1100 },
				{ from: 101, to: 350, price: 1310 }
			]
		});
	});

	it('scarta i metodi illeggibili, le fasce senza prezzo e le valute diverse dall’euro', () => {
		const methods = parseShippingMethods([
			null,
			{ id: 'x', name: 'senza id' },
			{
				id: 2,
				name: 'Lettera',
				shipping_method_costs: [
					{ from_grams: 14, to_grams: 20, price: { cents: 155, currency: 'EUR' } },
					{ from_grams: 21, to_grams: 50, price: { cents: 199, currency: 'USD' } },
					{ from_grams: 51, to_grams: 'x', price: { cents: 1, currency: 'EUR' } }
				]
			},
			{ id: 3, name: 'Senza fasce', shipping_method_costs: [] }
		]);
		expect(methods).toEqual([
			{
				id: 2,
				name: 'Lettera',
				tracked: false,
				days: null,
				freeQuantity: null,
				freePrice: null,
				maxSubtotal: null,
				costs: [{ from: 14, to: 20, price: 155 }]
			}
		]);
		expect(parseShippingMethods({ not: 'a list' })).toEqual([]);
	});
});
