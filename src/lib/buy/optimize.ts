/**
 * The purchase optimizer (spec fase 5 §6): which offer for every copy, so that cards plus shipping cost
 * the least. Two starts (cheapest per card, greedy cover), then a local search that closes sellers,
 * opens them and moves copies between them while the total goes down, then a kick out of the local
 * minimum (each seller of the best plan closed for good, search again). Everything is ordered by price
 * and id, so the result is repeatable.
 */
import { shippingFor } from './shipping.ts';
import type { Demand, Offer, Parcel, Plan, Seller } from './types.ts';

export interface OptimizeOptions {
	trackedOnly: boolean;
	/** Search time, in ms (default 2,000); the best plan found so far is returned. */
	timeLimitMs?: number;
	now?: () => number;
}

/** Cost of a parcel no method takes: large enough that any other choice wins. */
const INFEASIBLE = 1_000_000_000;

interface Problem {
	/** The card of every copy wanted, in the order of the demand. */
	units: string[];
	/** The units of each card. */
	unitsOfCard: Map<string, number[]>;
	/** Offers by card, cheapest first. */
	byCard: Map<string, Offer[]>;
	/** Offers by seller and card, cheapest first. */
	bySellerCard: Map<number, Map<string, Offer[]>>;
	sellerIds: number[];
	sellers: Map<number, Seller>;
	trackedOnly: boolean;
	/** Copies of each card no offer can cover (not enough copies on sale). */
	short: Map<string, number>;
}

interface State {
	/** The offer of every unit; null when nothing covers it. */
	units: (Offer | null)[];
	used: Map<number, number>;
	parcels: Map<number, { copies: number; subtotal: number }>;
	total: number;
}

type Change = [unit: number, offer: Offer | null];

const byPriceThenId = (a: Offer, b: Offer) => a.price - b.price || a.id - b.id;
const NO_OFFERS: Offer[] = [];

function problemOf(
	demand: Demand[],
	offers: Offer[],
	sellers: Map<number, Seller>,
	trackedOnly: boolean
): Problem {
	const byCard = new Map<string, Offer[]>();
	const bySellerCard = new Map<number, Map<string, Offer[]>>();
	for (const o of offers) {
		if (!sellers.has(o.sellerId) || o.quantity <= 0) continue;
		let list = byCard.get(o.cardKey);
		if (!list) byCard.set(o.cardKey, (list = []));
		list.push(o);
		let cards = bySellerCard.get(o.sellerId);
		if (!cards) bySellerCard.set(o.sellerId, (cards = new Map()));
		let own = cards.get(o.cardKey);
		if (!own) cards.set(o.cardKey, (own = []));
		own.push(o);
	}
	for (const list of byCard.values()) list.sort(byPriceThenId);
	for (const cards of bySellerCard.values())
		for (const list of cards.values()) list.sort(byPriceThenId);

	const units: string[] = [];
	const unitsOfCard = new Map<string, number[]>();
	const short = new Map<string, number>();
	for (const d of demand) {
		const onSale = (byCard.get(d.cardKey) ?? NO_OFFERS).reduce((n, o) => n + o.quantity, 0);
		const already = unitsOfCard.get(d.cardKey)?.length ?? 0;
		const covered = Math.max(0, Math.min(d.copies, onSale - already));
		let own = unitsOfCard.get(d.cardKey);
		if (!own) unitsOfCard.set(d.cardKey, (own = []));
		for (let i = 0; i < covered; i++) own.push(units.push(d.cardKey) - 1);
		if (covered < d.copies) short.set(d.cardKey, (short.get(d.cardKey) ?? 0) + d.copies - covered);
	}
	const sellerIds = [...bySellerCard.keys()].sort((a, b) => a - b);
	return { units, unitsOfCard, byCard, bySellerCard, sellerIds, sellers, trackedOnly, short };
}

const offersOf = (p: Problem, sellerId: number, card: string) =>
	p.bySellerCard.get(sellerId)?.get(card) ?? NO_OFFERS;

function parcelCost(p: Problem, sellerId: number, copies: number, subtotal: number): number {
	if (copies === 0) return 0;
	const s = shippingFor(p.sellers.get(sellerId)!.methods, copies, subtotal, {
		trackedOnly: p.trackedOnly
	});
	return s ? s.cost : INFEASIBLE;
}

function emptyState(p: Problem): State {
	return { units: p.units.map(() => null), used: new Map(), parcels: new Map(), total: 0 };
}

function cloneState(state: State): State {
	return {
		units: [...state.units],
		used: new Map(state.used),
		parcels: new Map([...state.parcels].map(([id, d]) => [id, { ...d }])),
		total: state.total
	};
}

/** The units of every open seller, in unit order. */
function unitsBySeller(state: State): Map<number, number[]> {
	const out = new Map<number, number[]>();
	state.units.forEach((o, unit) => {
		if (!o) return;
		let list = out.get(o.sellerId);
		if (!list) out.set(o.sellerId, (list = []));
		list.push(unit);
	});
	return out;
}

/**
 * The total after `changes`, or null when an offer would run out of copies. `state` is not touched.
 */
function evaluate(p: Problem, state: State, changes: Change[]): number | null {
	const used = new Map<Offer, number>();
	const parcels = new Map<number, { copies: number; subtotal: number }>();
	const parcelOf = (sellerId: number) => {
		let d = parcels.get(sellerId);
		if (!d) parcels.set(sellerId, (d = { copies: 0, subtotal: 0 }));
		return d;
	};
	let total = state.total;
	for (const [unit, next] of changes) {
		const prev = state.units[unit];
		if (prev === next) continue;
		if (prev) {
			used.set(prev, (used.get(prev) ?? 0) - 1);
			const d = parcelOf(prev.sellerId);
			d.copies--;
			d.subtotal -= prev.price;
			total -= prev.price;
		}
		if (next) {
			used.set(next, (used.get(next) ?? 0) + 1);
			const d = parcelOf(next.sellerId);
			d.copies++;
			d.subtotal += next.price;
			total += next.price;
		}
	}
	for (const [offer, delta] of used) {
		if (delta > 0 && (state.used.get(offer.id) ?? 0) + delta > offer.quantity) return null;
	}
	for (const [sellerId, d] of parcels) {
		if (d.copies === 0 && d.subtotal === 0) continue;
		const before = state.parcels.get(sellerId) ?? { copies: 0, subtotal: 0 };
		total -= parcelCost(p, sellerId, before.copies, before.subtotal);
		total += parcelCost(p, sellerId, before.copies + d.copies, before.subtotal + d.subtotal);
	}
	return total;
}

function apply(p: Problem, state: State, changes: Change[]): void {
	const touched = new Set<number>();
	for (const [unit, next] of changes) {
		const prev = state.units[unit];
		if (prev === next) continue;
		for (const [o, sign] of [
			[prev, -1],
			[next, 1]
		] as const) {
			if (!o) continue;
			state.used.set(o.id, (state.used.get(o.id) ?? 0) + sign);
			const parcel = state.parcels.get(o.sellerId) ?? { copies: 0, subtotal: 0 };
			parcel.copies += sign;
			parcel.subtotal += sign * o.price;
			state.parcels.set(o.sellerId, parcel);
			touched.add(o.sellerId);
		}
		state.units[unit] = next;
	}
	for (const sellerId of touched) {
		if (state.parcels.get(sellerId)!.copies === 0) state.parcels.delete(sellerId);
	}
	let total = 0;
	for (const o of state.units) if (o) total += o.price;
	for (const [sellerId, d] of state.parcels) total += parcelCost(p, sellerId, d.copies, d.subtotal);
	state.total = total;
}

const left = (state: State, extra: Map<number, number>, o: Offer) =>
	o.quantity - (state.used.get(o.id) ?? 0) - (extra.get(o.id) ?? 0);

/** The first offer of `list` (sorted) with copies left, given the copies `extra` already takes. */
function firstAvailable(
	list: Offer[],
	state: State,
	extra: Map<number, number>,
	accept?: (o: Offer) => boolean
): Offer | null {
	for (const o of list) if ((!accept || accept(o)) && left(state, extra, o) > 0) return o;
	return null;
}

const take = (extra: Map<number, number>, o: Offer) => extra.set(o.id, (extra.get(o.id) ?? 0) + 1);
/** A unit leaving `o` frees its copy for the other units of the same move. */
const release = (extra: Map<number, number>, o: Offer | null) => {
	if (o) extra.set(o.id, (extra.get(o.id) ?? 0) - 1);
};

/** Start A: every copy at the cheapest offer with copies left. */
function cheapestStart(p: Problem): State {
	const state = emptyState(p);
	const extra = new Map<number, number>();
	const changes: Change[] = [];
	p.units.forEach((card, unit) => {
		const o = firstAvailable(p.byCard.get(card) ?? NO_OFFERS, state, extra);
		if (o) {
			take(extra, o);
			changes.push([unit, o]);
		}
	});
	apply(p, state, changes);
	return state;
}

/**
 * Start B: open, one at a time, the seller that costs the least per copy it still covers (cheapest
 * offers plus its shipping), until every copy is covered.
 */
function greedyStart(p: Problem): State {
	const state = emptyState(p);
	const open = new Set<number>();
	for (;;) {
		let best: { ratio: number; changes: Change[] } | null = null;
		for (const sellerId of p.sellerIds) {
			if (open.has(sellerId)) continue;
			const extra = new Map<number, number>();
			const changes: Change[] = [];
			let cards = 0;
			for (const [card, own] of p.bySellerCard.get(sellerId)!) {
				for (const unit of p.unitsOfCard.get(card) ?? []) {
					if (state.units[unit]) continue;
					const o = firstAvailable(own, state, extra);
					if (!o) break;
					take(extra, o);
					changes.push([unit, o]);
					cards += o.price;
				}
			}
			if (changes.length === 0) continue;
			const ratio = (cards + parcelCost(p, sellerId, changes.length, cards)) / changes.length;
			if (!best || ratio < best.ratio) best = { ratio, changes };
		}
		if (!best) break;
		open.add(best.changes[0][1]!.sellerId);
		apply(p, state, best.changes);
	}
	return state;
}

/** Close a seller: its copies go to the cheapest open seller that has them, else anywhere else. */
function closeMove(p: Problem, state: State, sellerId: number, own: number[]): Change[] | null {
	const extra = new Map<number, number>();
	const changes: Change[] = [];
	const others = (o: Offer) => o.sellerId !== sellerId;
	const openOthers = (o: Offer) => others(o) && state.parcels.has(o.sellerId);
	for (const unit of own) {
		const list = p.byCard.get(p.units[unit]) ?? NO_OFFERS;
		const o =
			firstAvailable(list, state, extra, openOthers) ?? firstAvailable(list, state, extra, others);
		if (!o) return null;
		release(extra, state.units[unit]);
		take(extra, o);
		changes.push([unit, o]);
	}
	return changes;
}

/**
 * Open (or grow) a seller: it takes every copy it sells for less; then, one at a time, the whole of
 * other sellers' parcels when moving them saves their shipping.
 */
function openMove(
	p: Problem,
	state: State,
	sellerId: number,
	bySeller: Map<number, number[]>
): Change[] {
	const cards = p.bySellerCard.get(sellerId)!;
	const extra = new Map<number, number>();
	const changes: Change[] = [];
	const moved = new Set<number>();
	for (const [card, own] of cards) {
		for (const unit of p.unitsOfCard.get(card) ?? []) {
			const current = state.units[unit];
			if (current?.sellerId === sellerId) continue;
			const o = firstAvailable(own, state, extra);
			if (!o || (current && o.price >= current.price)) continue;
			release(extra, current);
			take(extra, o);
			changes.push([unit, o]);
			moved.add(unit);
		}
	}
	let total = changes.length > 0 ? evaluate(p, state, changes) : state.total;
	if (total === null) return [];
	for (const [other, units] of bySeller) {
		if (other === sellerId) continue;
		const absorb: Change[] = [];
		const extraTry = new Map(extra);
		let ok = true;
		for (const unit of units) {
			if (moved.has(unit)) continue;
			const o = firstAvailable(cards.get(p.units[unit]) ?? NO_OFFERS, state, extraTry);
			if (!o) {
				ok = false;
				break;
			}
			release(extraTry, state.units[unit]);
			take(extraTry, o);
			absorb.push([unit, o]);
		}
		if (!ok || absorb.length === 0) continue;
		const next = evaluate(p, state, [...changes, ...absorb]);
		if (next !== null && next < total) {
			changes.push(...absorb);
			for (const [unit] of absorb) moved.add(unit);
			for (const [id, n] of extraTry) extra.set(id, n);
			total = next;
		}
	}
	return changes;
}

/**
 * Move copies to another open seller, even at a higher price: one at a time, or every copy of a card at
 * once (one at a time may never reach a free-shipping threshold).
 */
function* relocateMoves(p: Problem, state: State, open: number[]): Generator<Change[]> {
	const none = new Map<number, number>();
	for (let unit = 0; unit < state.units.length; unit++) {
		const current = state.units[unit];
		for (const sellerId of open) {
			if (current?.sellerId === sellerId) continue;
			const o = firstAvailable(offersOf(p, sellerId, p.units[unit]), state, none);
			if (o) yield [[unit, o]];
		}
	}
	for (const [card, units] of p.unitsOfCard) {
		if (units.length < 2) continue;
		for (const sellerId of open) {
			const own = offersOf(p, sellerId, card);
			if (own.length === 0) continue;
			const extra = new Map<number, number>();
			const changes: Change[] = [];
			for (const unit of units) {
				const current = state.units[unit];
				if (current?.sellerId === sellerId) continue;
				const o = firstAvailable(own, state, extra);
				if (!o) break;
				release(extra, current);
				take(extra, o);
				changes.push([unit, o]);
			}
			if (changes.length > 1) yield changes;
		}
	}
}

/** Best-improvement local search over close, open and move moves, until none helps or time is up. */
function improve(p: Problem, state: State, deadline: number, now: () => number): State {
	while (now() < deadline) {
		let best: { total: number; changes: Change[] } | null = null;
		const consider = (changes: Change[] | null) => {
			if (!changes || changes.length === 0) return;
			const total = evaluate(p, state, changes);
			if (total !== null && total < state.total && (best === null || total < best.total)) {
				best = { total, changes };
			}
		};
		const bySeller = unitsBySeller(state);
		const open = [...bySeller.keys()].sort((a, b) => a - b);
		for (const sellerId of open) consider(closeMove(p, state, sellerId, bySeller.get(sellerId)!));
		for (const sellerId of p.sellerIds) consider(openMove(p, state, sellerId, bySeller));
		for (const changes of relocateMoves(p, state, open)) consider(changes);
		if (best === null) break;
		apply(p, state, (best as { changes: Change[] }).changes);
	}
	return state;
}

/** The plan of a state: parcels by seller id; copies of parcels no method takes count as unfilled. */
function planOf(p: Problem, state: State): Plan {
	const unfilled = new Map<string, number>();
	const parcels: Parcel[] = [];
	state.units.forEach((o, unit) => {
		if (!o) unfilled.set(p.units[unit], (unfilled.get(p.units[unit]) ?? 0) + 1);
	});
	const bySeller = unitsBySeller(state);
	for (const sellerId of [...bySeller.keys()].sort((a, b) => a - b)) {
		const offers = bySeller.get(sellerId)!.map((unit) => state.units[unit]!);
		const subtotal = offers.reduce((n, o) => n + o.price, 0);
		const s = shippingFor(p.sellers.get(sellerId)!.methods, offers.length, subtotal, {
			trackedOnly: p.trackedOnly
		});
		if (!s) {
			for (const o of offers) unfilled.set(o.cardKey, (unfilled.get(o.cardKey) ?? 0) + 1);
			continue;
		}
		const counts = new Map<number, number>();
		for (const o of offers) counts.set(o.id, (counts.get(o.id) ?? 0) + 1);
		parcels.push({
			sellerId,
			method: s.method,
			cost: s.cost,
			subtotal,
			copies: offers.length,
			items: [...counts].map(([offerId, copies]) => ({ offerId, copies }))
		});
	}
	for (const [card, copies] of p.short) unfilled.set(card, (unfilled.get(card) ?? 0) + copies);
	// in the order of the demand
	const order = [...p.unitsOfCard.keys()];
	const unfilledList = [...unfilled]
		.sort(([a], [b]) => order.indexOf(a) - order.indexOf(b))
		.map(([cardKey, copies]) => ({ cardKey, copies }));
	const cards = parcels.reduce((n, x) => n + x.subtotal, 0);
	const shipping = parcels.reduce((n, x) => n + x.cost, 0);
	return { total: cards + shipping, cards, shipping, parcels, unfilled: unfilledList };
}

const missingCopies = (plan: Plan) => plan.unfilled.reduce((n, u) => n + u.copies, 0);

/** Every copy at its cheapest offer, one parcel per seller (the "card by card" comparison). */
export function cheapestPerCard(
	demand: Demand[],
	offers: Offer[],
	sellers: Map<number, Seller>,
	opts: { trackedOnly: boolean }
): Plan {
	const p = problemOf(demand, offers, sellers, opts.trackedOnly);
	return planOf(p, cheapestStart(p));
}

/** The cheapest plan found (spec fase 5 §6.2). */
export function optimize(
	demand: Demand[],
	offers: Offer[],
	sellers: Map<number, Seller>,
	opts: OptimizeOptions
): Plan {
	const now = opts.now ?? (() => performance.now());
	const deadline = now() + (opts.timeLimitMs ?? 2000);
	const p = problemOf(demand, offers, sellers, opts.trackedOnly);
	const states = [cheapestStart(p), greedyStart(p)].map((s) => improve(p, s, deadline, now));
	// a kick out of the local minimum: close each seller of the best state for good, search again
	const best = states.reduce((a, b) => (b.total < a.total ? b : a));
	const bySeller = unitsBySeller(best);
	for (const sellerId of [...bySeller.keys()].sort((a, b) => a - b)) {
		if (now() >= deadline) break;
		const changes = closeMove(p, best, sellerId, bySeller.get(sellerId)!);
		if (!changes) continue;
		const kicked = cloneState(best);
		apply(p, kicked, changes);
		states.push(improve(p, kicked, deadline, now));
	}
	// fewest uncovered copies first, then the lowest total
	return states
		.map((s) => planOf(p, s))
		.reduce((a, b) =>
			missingCopies(b) < missingCopies(a) ||
			(missingCopies(b) === missingCopies(a) && b.total < a.total)
				? b
				: a
		);
}

/**
 * The seller who alone covers the most copies, then the cheapest of those (the "single seller"
 * comparison); null when no seller has any of the cards.
 */
export function singleSeller(
	demand: Demand[],
	offers: Offer[],
	sellers: Map<number, Seller>,
	opts: { trackedOnly: boolean }
): Plan | null {
	const p = problemOf(demand, offers, sellers, opts.trackedOnly);
	let best: Plan | null = null;
	for (const sellerId of p.sellerIds) {
		const state = emptyState(p);
		const extra = new Map<number, number>();
		const changes: Change[] = [];
		for (const [card, own] of p.bySellerCard.get(sellerId)!) {
			for (const unit of p.unitsOfCard.get(card) ?? []) {
				const o = firstAvailable(own, state, extra);
				if (!o) break;
				take(extra, o);
				changes.push([unit, o]);
			}
		}
		apply(p, state, changes);
		const plan = planOf(p, state);
		if (plan.parcels.length === 0) continue;
		if (
			!best ||
			missingCopies(plan) < missingCopies(best) ||
			(missingCopies(plan) === missingCopies(best) && plan.total < best.total)
		) {
			best = plan;
		}
	}
	return best;
}
