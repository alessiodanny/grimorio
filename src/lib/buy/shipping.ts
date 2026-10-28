/**
 * Shipping model of the optimizer (spec fase 5 §5): the cheapest method a seller offers for a parcel of
 * `copies` cards worth `subtotal`, by estimated weight, subtotal ceiling and free-shipping thresholds.
 */
import type { ShippingMethod } from './types.ts';

/** Estimated weight of a parcel: 12 g of envelope plus 2 g a card (one card: 14 g, the lowest bracket seen). */
export const parcelGrams = (copies: number) => 12 + 2 * copies;

/** Cost of one method for this parcel, or null when the method does not take it. */
function costOf(m: ShippingMethod, copies: number, subtotal: number, grams: number): number | null {
	if (m.maxSubtotal !== null && subtotal > m.maxSubtotal) return null;
	const bracket = m.costs.find((c) => grams >= c.from && grams <= c.to);
	if (!bracket) return null;
	if (m.freeQuantity !== null && copies >= m.freeQuantity) return 0;
	if (m.freePrice !== null && subtotal >= m.freePrice) return 0;
	return bracket.price;
}

/** The cheapest method that takes the parcel (ties: the lower id), or null when none does. */
export function shippingFor(
	methods: ShippingMethod[],
	copies: number,
	subtotal: number,
	opts: { trackedOnly: boolean }
): { method: ShippingMethod; cost: number } | null {
	const grams = parcelGrams(copies);
	let best: { method: ShippingMethod; cost: number } | null = null;
	for (const method of methods) {
		if (opts.trackedOnly && !method.tracked) continue;
		const cost = costOf(method, copies, subtotal, grams);
		if (cost === null) continue;
		if (!best || cost < best.cost || (cost === best.cost && method.id < best.method.id)) {
			best = { method, cost };
		}
	}
	return best;
}

type Json = Record<string, unknown>;
const isRecord = (value: unknown): value is Json => typeof value === 'object' && value !== null;
const intOrNull = (value: unknown): number | null =>
	Number.isInteger(value) ? (value as number) : null;
/** `{ cents, currency: 'EUR' }` → cents; anything else → null. */
const euroCents = (value: unknown): number | null =>
	isRecord(value) && value.currency === 'EUR' ? intOrNull(value.cents) : null;

/** The shipping methods of a CardTrader `/shipping_methods` answer; unreadable entries are dropped. */
export function parseShippingMethods(json: unknown): ShippingMethod[] {
	if (!Array.isArray(json)) return [];
	const methods: ShippingMethod[] = [];
	for (const m of json) {
		if (!isRecord(m)) continue;
		const id = intOrNull(m.id);
		if (id === null) continue;
		const costs = (Array.isArray(m.shipping_method_costs) ? m.shipping_method_costs : []).flatMap(
			(c) => {
				if (!isRecord(c)) return [];
				const from = intOrNull(c.from_grams);
				const to = intOrNull(c.to_grams);
				const price = euroCents(c.price);
				return from !== null && to !== null && price !== null ? [{ from, to, price }] : [];
			}
		);
		if (costs.length === 0) continue;
		const min = intOrNull(m.min_estimate_shipping_days);
		const max = intOrNull(m.max_estimate_shipping_days);
		methods.push({
			id,
			name: typeof m.name === 'string' ? m.name : '',
			tracked: m.tracked === true,
			days: min !== null && max !== null ? [min, max] : null,
			freeQuantity: intOrNull(m.free_shipping_threshold_quantity),
			freePrice: euroCents(m.free_shipping_threshold_price),
			maxSubtotal: euroCents(m.max_cart_subtotal_price),
			costs
		});
	}
	return methods;
}
