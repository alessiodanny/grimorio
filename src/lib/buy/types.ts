/**
 * Types of the purchase optimizer (spec fase 5). Prices are in euro cents, weights in grams.
 */

/** A seller's shipping method towards the buyer (CardTrader `/shipping_methods`). */
export interface ShippingMethod {
	id: number;
	name: string;
	tracked: boolean;
	/** Estimated days, from-to. */
	days: [number, number] | null;
	/** Free shipping from this many copies. */
	freeQuantity: number | null;
	/** Free shipping from this subtotal. */
	freePrice: number | null;
	/** The method is not offered above this subtotal. */
	maxSubtotal: number | null;
	/** Weight brackets, in no particular order. */
	costs: Array<{ from: number; to: number; price: number }>;
}

/** One copy on sale: `quantity` copies of a card at `price` each, from one seller. */
export interface Offer {
	id: number;
	/** The requested card this offer satisfies (an oracle id, for the pages). */
	cardKey: string;
	sellerId: number;
	price: number;
	quantity: number;
}

export interface Seller {
	id: number;
	methods: ShippingMethod[];
}

/** Copies wanted of one card. */
export interface Demand {
	cardKey: string;
	copies: number;
}

export interface Parcel {
	sellerId: number;
	method: ShippingMethod;
	/** Shipping cost (0 when free). */
	cost: number;
	/** Cards only. */
	subtotal: number;
	copies: number;
	items: Array<{ offerId: number; copies: number }>;
}

export interface Plan {
	/** Cards plus shipping. */
	total: number;
	cards: number;
	shipping: number;
	parcels: Parcel[];
	/** Copies no offer could cover. */
	unfilled: Demand[];
}
