/**
 * The purchase optimizer for the `/buy` page (spec fase 5 §6–§8): list → cards → offers → the best
 * cart and the comparisons, ready for the page. Nothing is saved; only the rate limit counts requests.
 */
import type postgres from 'postgres';
import { parseDeckFile } from '../../deck/file-import.ts';
import { cheapestPerCard, optimize, singleSeller } from '../../buy/optimize.ts';
import type { Demand, Plan, ShippingMethod } from '../../buy/types.ts';
import { withParams } from '../../shop-links.ts';
import { ownedCounts } from '../collection/repo.ts';
import type { Db } from '../db/client.ts';
import { textTooLong } from '../deck/import.ts';
import { resolveNames } from '../deck/names.ts';
import { getDeckForViewer } from '../deck/repo.ts';
import type { SearchIndex } from '../index/build.ts';
import { createRateLimiter } from '../rate-limit.ts';
import { listWishlist } from '../wishlist/repo.ts';
import {
	loadCandidates,
	type BuyFilters,
	type CandidateOffer,
	type SellerInfo
} from './candidates.ts';

export const BUY_LIMITS = {
	/** Different cards in a list. */
	cards: 150,
	/** Copies in a list. */
	copies: 250,
	/** Optimizations per IP per window. */
	perWindow: 20,
	windowMs: 10 * 60_000
} as const;

const limiter = createRateLimiter({ limit: BUY_LIMITS.perWindow, windowMs: BUY_LIMITS.windowMs });

export interface ItemView {
	name: string;
	set: string;
	cn: string;
	lang: string;
	foil: boolean;
	condition: number;
	price: number;
	copies: number;
	/** The card on CardTrader (with the affiliate params, if any). */
	href: string;
}

export interface ParcelView {
	seller: { username: string; country: string; pro: boolean; zero: boolean };
	method: { name: string; tracked: boolean; days: [number, number] | null };
	cost: number;
	subtotal: number;
	copies: number;
	items: ItemView[];
}

export interface PlanSummary {
	total: number;
	cards: number;
	shipping: number;
	parcels: number;
	/** Copies this plan leaves out. */
	missing: number;
}

export interface BuyResult {
	cards: number;
	copies: number;
	best: PlanSummary & {
		parcelList: ParcelView[];
		unfilled: Array<{ name: string; copies: number }>;
	};
	naive: PlanSummary;
	single: (PlanSummary & { seller: string }) | null;
	/** CardTrader Zero: cards only, the hub's shipping is not known. */
	zero: { cards: number; missing: number } | null;
	/** Cardmarket price guide: cards only. */
	cardmarket: { cards: number; missing: number };
	/** Offers left out: their seller's shipping methods are not read yet. */
	noShipping: number;
	/** When the offers were read (the last successful CardTrader run). */
	offersDate: string | null;
	/** Euro cents over the budget, or null. */
	overBudget: number | null;
}

export type BuyOutcome =
	| { status: 'ok'; result: BuyResult; unresolved: string[] }
	| { status: 'empty'; unresolved: string[] }
	| { status: 'too-long' }
	| { status: 'too-many'; cards: number; copies: number }
	| { status: 'limited'; retryAfterS: number }
	| { status: 'loading' }
	/** No offer saved yet: the first price run with offers has not happened. */
	| { status: 'no-offers' };

export interface WantedCard {
	oracleId: string;
	name: string;
	copies: number;
}

/** The cards of a list (main, commander and sideboard; the maybeboard is not bought). */
export function readBuyList(
	index: SearchIndex,
	text: string
): { wanted: WantedCard[]; unresolved: string[] } {
	const { lines } = parseDeckFile(text);
	const { resolved, unresolved } = resolveNames(
		index,
		lines.filter((l) => l.board !== 'maybe')
	);
	const wanted = new Map<string, WantedCard>();
	for (const r of resolved) {
		const seen = wanted.get(r.oracleId);
		if (seen) seen.copies += r.quantity;
		else wanted.set(r.oracleId, { oracleId: r.oracleId, name: r.cardName, copies: r.quantity });
	}
	return { wanted: [...wanted.values()], unresolved: unresolved.map((u) => u.name) };
}

const missingOf = (plan: Plan) => plan.unfilled.reduce((n, u) => n + u.copies, 0);
const summary = (plan: Plan): PlanSummary => ({
	total: plan.total,
	cards: plan.cards,
	shipping: plan.shipping,
	parcels: plan.parcels.length,
	missing: missingOf(plan)
});

/** Cardmarket's minimum of each card (any printing, the chosen finish), times the copies; cents. */
function cardmarketReference(
	index: SearchIndex,
	wanted: WantedCard[],
	foil: BuyFilters['foil']
): { cards: number; missing: number } {
	let cards = 0;
	let missing = 0;
	for (const w of wanted) {
		let min: number | null = null;
		for (const p of index.byOracleId.get(w.oracleId)?.printings ?? []) {
			if (p.digital) continue;
			const prices = foil === 'no' ? [p.cm] : foil === 'only' ? [p.cmFoil] : [p.cm, p.cmFoil];
			for (const price of prices) if (price !== null && (min === null || price < min)) min = price;
		}
		if (min === null) missing += w.copies;
		else cards += Math.round(min * 100) * w.copies;
	}
	return { cards, missing };
}

function parcelViews(
	plan: Plan,
	offers: Map<number, CandidateOffer>,
	sellers: Map<number, SellerInfo>,
	index: SearchIndex,
	affiliate: string | undefined
): ParcelView[] {
	return plan.parcels.map((parcel) => {
		const seller = sellers.get(parcel.sellerId)!;
		const method: ShippingMethod = parcel.method;
		return {
			seller: {
				username: seller.username,
				country: seller.country,
				pro: seller.pro,
				zero: seller.zero
			},
			method: { name: method.name, tracked: method.tracked, days: method.days },
			cost: parcel.cost,
			subtotal: parcel.subtotal,
			copies: parcel.copies,
			items: parcel.items
				.map(({ offerId, copies }) => {
					const o = offers.get(offerId)!;
					const card = index.byOracleId.get(o.cardKey);
					const printing = card?.printings.find((p) => p.id === o.printingId);
					return {
						name: card?.name ?? '',
						set: printing?.set ?? '',
						cn: printing?.cn ?? '',
						lang: printing?.lang ?? '',
						foil: o.foil,
						condition: o.condition,
						price: o.price,
						copies,
						href: withParams(`https://www.cardtrader.com/cards/${o.blueprintId}`, affiliate)
					};
				})
				.sort((a, b) => a.name.localeCompare(b.name) || a.price - b.price)
		};
	});
}

export interface BuyDeps {
	sql: postgres.Sql;
	index: SearchIndex | null;
	ip: string;
	affiliate?: string;
	now?: number;
	/** Time given to the optimizer (default 2 s). */
	timeLimitMs?: number;
}

/** Runs the optimizer on a list. */
export async function runBuy(
	deps: BuyDeps,
	text: string,
	filters: BuyFilters
): Promise<BuyOutcome> {
	const { sql, index } = deps;
	if (!index) return { status: 'loading' };
	if (textTooLong(text)) return { status: 'too-long' };
	const { wanted, unresolved } = readBuyList(index, text);
	if (wanted.length === 0) return { status: 'empty', unresolved };
	const copies = wanted.reduce((n, w) => n + w.copies, 0);
	if (wanted.length > BUY_LIMITS.cards || copies > BUY_LIMITS.copies) {
		return { status: 'too-many', cards: wanted.length, copies };
	}
	const allowed = limiter.check(`buy:${deps.ip}`, deps.now ?? Date.now());
	if (!allowed.ok) return { status: 'limited', retryAfterS: allowed.retryAfterS };
	// otherwise every card would look "not found with these filters"
	const [{ any }] = await sql<
		{ any: boolean }[]
	>`SELECT EXISTS (SELECT 1 FROM cardtrader_offers) AS any`;
	if (!any) return { status: 'no-offers' };

	const candidates = await loadCandidates(
		sql,
		index,
		wanted.map((w) => w.oracleId),
		filters
	);
	const demand: Demand[] = wanted.map((w) => ({ cardKey: w.oracleId, copies: w.copies }));
	const opts = { trackedOnly: filters.trackedOnly };
	const best = optimize(demand, candidates.offers, candidates.sellers, {
		...opts,
		timeLimitMs: deps.timeLimitMs
	});
	const naive = cheapestPerCard(demand, candidates.offers, candidates.sellers, opts);
	const single = singleSeller(demand, candidates.offers, candidates.sellers, opts);
	const zeroIds = new Set([...candidates.sellers.values()].filter((s) => s.zero).map((s) => s.id));
	const zeroOffers = candidates.offers.filter((o) => zeroIds.has(o.sellerId));
	// Zero: one hub parcel whose cost CardTrader does not publish, so only the cards count
	const zeroPlan = zeroOffers.length
		? cheapestPerCard(
				demand,
				zeroOffers.map((o) => ({ ...o, sellerId: 0 })),
				new Map([[0, { id: 0, methods: [FREE_PARCEL] }]]),
				opts
			)
		: null;

	const offersById = new Map(candidates.offers.map((o) => [o.id, o]));
	const names = new Map(wanted.map((w) => [w.oracleId, w.name]));
	const [run] = await sql<{ at: Date | string }[]>`
		SELECT finished_at AS at FROM import_runs
		WHERE kind = 'cardtrader' AND status = 'succeeded' ORDER BY id DESC LIMIT 1`;
	const result: BuyResult = {
		cards: wanted.length,
		copies,
		best: {
			...summary(best),
			parcelList: parcelViews(best, offersById, candidates.sellers, index, deps.affiliate),
			unfilled: best.unfilled.map((u) => ({ name: names.get(u.cardKey) ?? '', copies: u.copies }))
		},
		naive: summary(naive),
		single: single
			? {
					...summary(single),
					seller: candidates.sellers.get(single.parcels[0].sellerId)!.username
				}
			: null,
		zero: zeroPlan ? { cards: zeroPlan.cards, missing: missingOf(zeroPlan) } : null,
		cardmarket: cardmarketReference(index, wanted, filters.foil),
		noShipping: candidates.noShipping,
		offersDate: run ? new Date(run.at).toISOString() : null,
		overBudget:
			filters.budget !== null && best.total > filters.budget ? best.total - filters.budget : null
	};
	return { status: 'ok', result, unresolved };
}

/** A method that takes any parcel for free: Zero's cards-only comparison. */
const FREE_PARCEL: ShippingMethod = {
	id: 0,
	name: 'CardTrader Zero',
	tracked: true,
	days: null,
	freeQuantity: null,
	freePrice: null,
	maxSubtotal: null,
	costs: [{ from: 0, to: Number.MAX_SAFE_INTEGER, price: 0 }]
};

const BASIC_LAND = /\bBasic\b.*\bLand\b/;

/**
 * The list to buy for a deck (spec fase 5 §7.1): for its owner with a collection, the missing copies;
 * otherwise every card of main, commander and sideboard but the basic lands. Null when the viewer may not
 * see the deck.
 */
export async function deckBuyList(
	db: Db,
	index: SearchIndex,
	deckId: string,
	viewerId: string | null
): Promise<{ name: string; text: string; missingOnly: boolean } | null> {
	const view = await getDeckForViewer(db, deckId, viewerId);
	if (!view) return null;
	const needed = new Map<string, { name: string; copies: number }>();
	for (const c of view.cards) {
		if (c.board === 'maybe') continue;
		const card = index.byOracleId.get(c.oracleId);
		if (card && BASIC_LAND.test(card.faces[0]?.typeLine ?? '')) continue;
		const seen = needed.get(c.oracleId);
		if (seen) seen.copies += c.quantity;
		else needed.set(c.oracleId, { name: card?.name ?? c.cardName, copies: c.quantity });
	}
	let missingOnly = false;
	if (view.isOwner && viewerId) {
		const owned = await ownedCounts(db, viewerId);
		// fase 4 §7.4: with a collection, only what is missing
		if (owned.size > 0) {
			missingOnly = true;
			for (const [oracleId, n] of needed) n.copies -= owned.get(oracleId) ?? 0;
		}
	}
	const text = [...needed.values()]
		.filter((n) => n.copies > 0)
		.map((n) => `${n.copies} ${n.name}`)
		.join('\n');
	return { name: view.deck.name, text, missingOnly };
}

/**
 * «Buy these cards» from the wishlist (spec fase 10 §8): one copy of each card, by name. The
 * optimizer reasons by card name with one foil filter, so printing and finish are not imposed.
 */
export async function wishlistBuyList(
	db: Db,
	index: SearchIndex,
	userId: string
): Promise<{ text: string; count: number }> {
	const names = new Set<string>();
	for (const row of await listWishlist(db, userId)) {
		const card = index.byOracleId.get(row.oracleId);
		if (card) names.add(card.name);
	}
	return { text: [...names].map((name) => `1 ${name}`).join('\n'), count: names.size };
}
