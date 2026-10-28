/**
 * From the requested cards to the offers the optimizer may use (spec fase 5 §6.2, §7.2): every printing
 * of each card in the accepted languages, the stored offers that pass the filters, and their sellers with
 * the shipping methods. Sellers whose methods were never read are left out and counted.
 */
import type postgres from 'postgres';
import type { Offer, ShippingMethod } from '../../buy/types.ts';
import type { SearchIndex } from '../index/build.ts';

export type FoilFilter = 'no' | 'any' | 'only';

export interface BuyFilters {
	/** Scryfall language codes. */
	langs: string[];
	/** Worst condition accepted: 1 Near Mint, 2 Slightly Played … 5 Poor. */
	minCondition: number;
	foil: FoilFilter;
	/** Seller countries (ISO alpha-2); null: the whole EU. */
	countries: string[] | null;
	trackedOnly: boolean;
	/** Euro cents, or null. */
	budget: number | null;
}

export interface CandidateOffer extends Offer {
	printingId: string;
	foil: boolean;
	condition: number;
	blueprintId: number;
}

export interface SellerInfo {
	id: number;
	username: string;
	country: string;
	pro: boolean;
	zero: boolean;
	methods: ShippingMethod[];
}

export interface Candidates {
	offers: CandidateOffer[];
	sellers: Map<number, SellerInfo>;
	/** Offers left out because their seller's shipping methods are not known yet. */
	noShipping: number;
}

/** Offers kept per card besides those of sellers having two or more of the cards (spec §6.2). */
const PER_CARD = 40;

export async function loadCandidates(
	sql: postgres.Sql,
	index: SearchIndex,
	oracleIds: string[],
	filters: BuyFilters
): Promise<Candidates> {
	const cardOf = new Map<string, string>();
	for (const oracleId of oracleIds) {
		for (const p of index.byOracleId.get(oracleId)?.printings ?? []) {
			if (!p.digital && filters.langs.includes(p.lang)) cardOf.set(p.id, oracleId);
		}
	}
	const empty: Candidates = { offers: [], sellers: new Map(), noShipping: 0 };
	if (cardOf.size === 0) return empty;

	const rows = await sql<
		{
			printing_id: string;
			foil: boolean;
			seller_id: number;
			condition: number;
			price: number;
			quantity: number;
			blueprint_id: number;
			has_shipping: boolean;
		}[]
	>`
		SELECT o.printing_id::text, o.foil, o.seller_id, o.condition, o.price, o.quantity, o.blueprint_id,
			s.shipping IS NOT NULL AS has_shipping
		FROM cardtrader_offers o
		JOIN cardtrader_sellers s ON s.id = o.seller_id
		WHERE o.printing_id = ANY(${[...cardOf.keys()]}::uuid[])
			AND (${filters.foil === 'any'} OR o.foil = ${filters.foil === 'only'})
			AND o.condition <= ${filters.minCondition}
			AND (${filters.countries === null} OR s.country = ANY(${filters.countries ?? []}::text[]))
		ORDER BY o.price, o.seller_id, o.printing_id, o.condition`;

	let noShipping = 0;
	let id = 0;
	const all: CandidateOffer[] = [];
	for (const r of rows) {
		if (!r.has_shipping) {
			noShipping++;
			continue;
		}
		all.push({
			id: ++id,
			cardKey: cardOf.get(r.printing_id)!,
			sellerId: r.seller_id,
			price: r.price,
			quantity: r.quantity,
			printingId: r.printing_id,
			foil: r.foil,
			condition: r.condition,
			blueprintId: r.blueprint_id
		});
	}

	// the cheapest of each card, plus every offer of the sellers that have two or more of the cards
	const cardsOfSeller = new Map<number, Set<string>>();
	for (const o of all) {
		let cards = cardsOfSeller.get(o.sellerId);
		if (!cards) cardsOfSeller.set(o.sellerId, (cards = new Set()));
		cards.add(o.cardKey);
	}
	const seen = new Map<string, number>();
	const offers = all.filter((o) => {
		const n = (seen.get(o.cardKey) ?? 0) + 1;
		seen.set(o.cardKey, n);
		return n <= PER_CARD || cardsOfSeller.get(o.sellerId)!.size >= 2;
	});

	const sellerIds = [...new Set(offers.map((o) => o.sellerId))];
	const sellerRows = sellerIds.length
		? await sql<
				{
					id: number;
					username: string;
					country: string;
					pro: boolean;
					zero: boolean;
					shipping: ShippingMethod[];
				}[]
			>`
				SELECT id, username, country, pro, zero, shipping FROM cardtrader_sellers
				WHERE id = ANY(${sellerIds}::int[])`
		: [];
	const sellers = new Map(
		sellerRows.map((s) => [
			s.id,
			{
				id: s.id,
				username: s.username,
				country: s.country,
				pro: s.pro,
				zero: s.zero,
				methods: s.shipping
			}
		])
	);
	return { offers, sellers, noShipping };
}
