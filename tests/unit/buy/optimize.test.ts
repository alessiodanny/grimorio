import { describe, expect, it } from 'vitest';
import { cheapestPerCard, optimize, singleSeller } from '#lib/buy/optimize.ts';
import { shippingFor } from '#lib/buy/shipping.ts';
import type { Demand, Offer, Plan, Seller, ShippingMethod } from '#lib/buy/types.ts';

const opts = { trackedOnly: false };

/** A seller with one flat-rate method (any weight up to 2 kg), optionally free above a subtotal. */
function seller(id: number, flat: number, freePrice: number | null = null): Seller {
	const method: ShippingMethod = {
		id: id * 10,
		name: `spedizione ${id}`,
		tracked: false,
		days: null,
		freeQuantity: null,
		freePrice,
		maxSubtotal: null,
		costs: [{ from: 0, to: 2000, price: flat }]
	};
	return { id, methods: [method] };
}

let nextId = 1;
const offer = (cardKey: string, sellerId: number, price: number, quantity = 4): Offer => ({
	id: nextId++,
	cardKey,
	sellerId,
	price,
	quantity
});

const sellersOf = (...list: Seller[]) => new Map(list.map((s) => [s.id, s]));

/** The plan's total, recomputed from its parcels (checks the plan is consistent). */
function recount(plan: Plan, offers: Offer[]): number {
	const byId = new Map(offers.map((o) => [o.id, o]));
	let total = 0;
	for (const p of plan.parcels) {
		let subtotal = 0;
		for (const item of p.items) subtotal += byId.get(item.offerId)!.price * item.copies;
		expect(p.subtotal).toBe(subtotal);
		total += subtotal + p.cost;
	}
	return total;
}

describe('cheapestPerCard', () => {
	it('ogni copia all’offerta più economica, con un pacco per venditore', () => {
		const offers = [offer('a', 1, 100), offer('a', 2, 90), offer('b', 1, 50)];
		const plan = cheapestPerCard(
			[
				{ cardKey: 'a', copies: 1 },
				{ cardKey: 'b', copies: 1 }
			],
			offers,
			sellersOf(seller(1, 300), seller(2, 300)),
			opts
		);
		expect(plan.cards).toBe(140);
		expect(plan.shipping).toBe(600);
		expect(plan.total).toBe(740);
		expect(plan.parcels.map((p) => p.sellerId)).toEqual([1, 2]);
	});

	it('rispetta le quantità disponibili e segnala le copie scoperte', () => {
		const offers = [offer('a', 1, 100, 1), offer('a', 2, 200, 1)];
		const plan = cheapestPerCard(
			[
				{ cardKey: 'a', copies: 3 },
				{ cardKey: 'z', copies: 1 }
			],
			offers,
			sellersOf(seller(1, 0), seller(2, 0)),
			opts
		);
		expect(plan.cards).toBe(300);
		expect(plan.unfilled).toEqual([
			{ cardKey: 'a', copies: 1 },
			{ cardKey: 'z', copies: 1 }
		]);
	});
});

describe('optimize', () => {
	it('consolida su un venditore quando la spedizione risparmiata vale più della differenza', () => {
		// carta per carta: a da 2 (90) + b da 1 (50) + due spedizioni (600) = 740
		// tutto da 1: 100 + 50 + 300 = 450
		const offers = [offer('a', 1, 100), offer('a', 2, 90), offer('b', 1, 50)];
		const sellers = sellersOf(seller(1, 300), seller(2, 300));
		const demand = [
			{ cardKey: 'a', copies: 1 },
			{ cardKey: 'b', copies: 1 }
		];
		const plan = optimize(demand, offers, sellers, opts);
		expect(plan.total).toBe(450);
		expect(plan.parcels).toHaveLength(1);
		expect(recount(plan, offers)).toBe(plan.total);
	});

	it('non consolida quando la differenza di prezzo supera la spedizione', () => {
		const offers = [offer('a', 1, 2000), offer('a', 2, 100), offer('b', 1, 50)];
		const sellers = sellersOf(seller(1, 300), seller(2, 300));
		const plan = optimize(
			[
				{ cardKey: 'a', copies: 1 },
				{ cardKey: 'b', copies: 1 }
			],
			offers,
			sellers,
			opts
		);
		expect(plan.total).toBe(100 + 50 + 600);
		expect(plan.parcels).toHaveLength(2);
	});

	it('sfrutta la soglia di spedizione gratuita', () => {
		// da 1 la spedizione è gratis da 500 di subtotale: conviene prendere tutto lì anche se a costa di più
		const offers = [offer('a', 1, 300), offer('a', 2, 250), offer('b', 1, 200), offer('b', 2, 190)];
		const sellers = sellersOf(seller(1, 400, 500), seller(2, 400));
		const plan = optimize(
			[
				{ cardKey: 'a', copies: 1 },
				{ cardKey: 'b', copies: 1 }
			],
			offers,
			sellers,
			opts
		);
		expect(plan.total).toBe(500);
		expect(plan.shipping).toBe(0);
	});

	it('divide le copie di una carta tra venditori quando le quantità non bastano', () => {
		const offers = [offer('a', 1, 100, 2), offer('a', 2, 100, 2)];
		const plan = optimize(
			[{ cardKey: 'a', copies: 4 }],
			offers,
			sellersOf(seller(1, 100), seller(2, 100)),
			opts
		);
		expect(plan.cards).toBe(400);
		expect(plan.parcels).toHaveLength(2);
		expect(plan.unfilled).toEqual([]);
	});

	it('lascia fuori le copie che nessuno vende e i pacchi che nessun metodo accetta', () => {
		const letterOnly: Seller = {
			id: 1,
			methods: [{ ...seller(1, 100).methods[0], maxSubtotal: 1000 }]
		};
		const offers = [offer('a', 1, 5000)];
		const plan = optimize(
			[
				{ cardKey: 'a', copies: 1 },
				{ cardKey: 'b', copies: 2 }
			],
			offers,
			sellersOf(letterOnly),
			opts
		);
		expect(plan.parcels).toEqual([]);
		expect(plan.unfilled).toEqual([
			{ cardKey: 'a', copies: 1 },
			{ cardKey: 'b', copies: 2 }
		]);
		expect(plan.total).toBe(0);
	});

	it('è deterministico e non dipende dall’ordine delle offerte', () => {
		const offers = [offer('a', 1, 100), offer('a', 2, 100), offer('b', 1, 100), offer('b', 2, 100)];
		const sellers = sellersOf(seller(1, 300), seller(2, 300));
		const demand = [
			{ cardKey: 'a', copies: 1 },
			{ cardKey: 'b', copies: 1 }
		];
		const one = optimize(demand, offers, sellers, opts);
		const two = optimize(demand, [...offers].reverse(), sellers, opts);
		expect(two).toEqual(one);
		expect(one.parcels.map((p) => p.sellerId)).toEqual([1]);
	});

	it('si ferma al tempo massimo restituendo comunque un carrello valido', () => {
		const offers = [offer('a', 1, 100), offer('a', 2, 90), offer('b', 1, 50)];
		let t = 0;
		const plan = optimize(
			[
				{ cardKey: 'a', copies: 1 },
				{ cardKey: 'b', copies: 1 }
			],
			offers,
			sellersOf(seller(1, 300), seller(2, 300)),
			{
				...opts,
				timeLimitMs: 10,
				now: () => (t += 100)
			}
		);
		expect(recount(plan, offers)).toBe(plan.total);
		expect(plan.unfilled).toEqual([]);
	});
});

describe('singleSeller', () => {
	it('il venditore che copre più copie, poi quello che costa meno', () => {
		const offers = [
			offer('a', 1, 100),
			offer('b', 1, 100),
			offer('a', 2, 10),
			offer('b', 2, 10),
			offer('c', 3, 10)
		];
		const best = singleSeller(
			[
				{ cardKey: 'a', copies: 1 },
				{ cardKey: 'b', copies: 1 },
				{ cardKey: 'c', copies: 1 }
			],
			offers,
			sellersOf(seller(1, 100), seller(2, 100), seller(3, 100)),
			opts
		);
		expect(best?.parcels[0].sellerId).toBe(2);
		expect(best?.total).toBe(120);
		expect(best?.unfilled).toEqual([{ cardKey: 'c', copies: 1 }]);
	});

	it('null senza offerte', () => {
		expect(singleSeller([{ cardKey: 'a', copies: 1 }], [], new Map(), opts)).toBeNull();
	});
});

// ---- brute force on small random instances ----------------------------------------------------

/** Deterministic PRNG (mulberry32). */
function rng(seed: number) {
	return () => {
		seed = (seed + 0x6d2b79f5) | 0;
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** The exact optimum: every assignment of every copy to an offer, within the quantities. */
function bruteForce(demand: Demand[], offers: Offer[], sellers: Map<number, Seller>): number {
	const units = demand.flatMap((d) => Array.from({ length: d.copies }, () => d.cardKey));
	const choices = units.map((card) => offers.filter((o) => o.cardKey === card));
	let best = Infinity;
	const used = new Map<number, number>();
	const pick: Offer[] = [];
	function walk(i: number) {
		if (i === units.length) {
			const parcels = new Map<number, { copies: number; subtotal: number }>();
			let total = 0;
			for (const o of pick) {
				const p = parcels.get(o.sellerId) ?? { copies: 0, subtotal: 0 };
				p.copies++;
				p.subtotal += o.price;
				parcels.set(o.sellerId, p);
				total += o.price;
			}
			for (const [id, p] of parcels) {
				const s = shippingFor(sellers.get(id)!.methods, p.copies, p.subtotal, opts);
				if (!s) return;
				total += s.cost;
			}
			best = Math.min(best, total);
			return;
		}
		for (const o of choices[i]) {
			if ((used.get(o.id) ?? 0) >= o.quantity) continue;
			used.set(o.id, (used.get(o.id) ?? 0) + 1);
			pick.push(o);
			walk(i + 1);
			pick.pop();
			used.set(o.id, used.get(o.id)! - 1);
		}
	}
	walk(0);
	return best;
}

describe('optimize contro la soluzione esatta', () => {
	it('su 40 istanze casuali trova l’ottimo o ci resta entro il 3%, mai peggio di carta per carta', () => {
		let exact = 0;
		for (let seed = 1; seed <= 40; seed++) {
			const random = rng(seed);
			const nSellers = 2 + Math.floor(random() * 4); // 2-5
			const nCards = 2 + Math.floor(random() * 3); // 2-4
			const sellers = new Map<number, Seller>();
			for (let s = 1; s <= nSellers; s++) {
				const flat = 100 + Math.floor(random() * 500);
				const free = random() < 0.3 ? 500 + Math.floor(random() * 1500) : null;
				sellers.set(s, seller(s, flat, free));
			}
			const offers: Offer[] = [];
			const demand: Demand[] = [];
			for (let c = 0; c < nCards; c++) {
				const card = `c${c}`;
				demand.push({ cardKey: card, copies: 1 + Math.floor(random() * 2) });
				for (let s = 1; s <= nSellers; s++) {
					if (random() < 0.7)
						offers.push(
							offer(card, s, 50 + Math.floor(random() * 1000), 1 + Math.floor(random() * 2))
						);
				}
			}
			const optimum = bruteForce(demand, offers, sellers);
			const plan = optimize(demand, offers, sellers, opts);
			const naive = cheapestPerCard(demand, offers, sellers, opts);
			if (!Number.isFinite(optimum) || plan.unfilled.length > 0) continue;
			expect(recount(plan, offers), `seed ${seed}`).toBe(plan.total);
			expect(plan.total, `seed ${seed}`).toBeLessThanOrEqual(naive.total);
			expect(plan.total, `seed ${seed}`).toBeLessThanOrEqual(Math.ceil(optimum * 1.03));
			if (plan.total === optimum) exact++;
		}
		// the heuristic is expected to find the exact optimum on most small instances
		expect(exact).toBeGreaterThanOrEqual(30);
	});
});
