import { beforeAll, describe, expect, it } from 'vitest';
import type { ShippingMethod } from '../../src/lib/buy/types.ts';
import { loadCandidates, type BuyFilters } from '../../src/lib/server/buy/candidates.ts';
import { BUY_LIMITS, deckBuyList, runBuy } from '../../src/lib/server/buy/run.ts';
import type { IndexedCard } from '../../src/lib/query/types.ts';
import { useSeededDb } from './seed';

const seeded = useSeededDb();

const flat = (price: number, freePrice: number | null = null): ShippingMethod[] => [
	{
		id: 1,
		name: 'Posta',
		tracked: true,
		days: [2, 5],
		freeQuantity: null,
		freePrice,
		maxSubtotal: null,
		costs: [{ from: 0, to: 2000, price }]
	}
];

const filters = (over: Partial<BuyFilters> = {}): BuyFilters => ({
	langs: ['en'],
	minCondition: 1,
	foil: 'no',
	countries: null,
	trackedOnly: false,
	budget: null,
	...over
});

/** Two cards with an English, non-digital printing, and those printings. */
let a: IndexedCard;
let b: IndexedCard;
const english = (card: IndexedCard) => card.printings.find((p) => p.lang === 'en' && !p.digital)!;
let ip = 0;
const deps = (over: object = {}) => {
	const { ctx, index } = seeded();
	return { sql: ctx.sql, index, ip: `10.0.0.${++ip}`, ...over };
};

beforeAll(async () => {
	const { ctx, index } = seeded();
	const cards = index.cards.filter(
		(c) =>
			!c.isExtra &&
			!/Basic/.test(c.faces[0].typeLine) &&
			c.printings.some((p) => p.lang === 'en' && !p.digital)
	);
	[a, b] = cards;
	const pa = english(a).id;
	const pb = english(b).id;
	const it = (id: number, country: string, shipping: ShippingMethod[] | null, zero = false) => ({
		id,
		username: `seller-${id}`,
		country,
		pro: id === 1,
		zero,
		shipping: shipping === null ? null : JSON.stringify(shipping),
		seen_on: '2026-10-28'
	});
	for (const s of [
		it(1, 'IT', flat(500), true), // has both cards
		it(2, 'DE', flat(500)), // cheaper for a only
		it(3, 'FR', null) // shipping not read yet
	]) {
		await ctx.sql`
			INSERT INTO cardtrader_sellers (id, username, country, pro, zero, shipping, seen_on)
			VALUES (${s.id}, ${s.username}, ${s.country}, ${s.pro}, ${s.zero}, ${s.shipping}::jsonb, ${s.seen_on})`;
	}
	const offer = (printing: string, seller: number, price: number, extra: object = {}) => ({
		printing_id: printing,
		foil: false,
		seller_id: seller,
		condition: 1,
		price,
		quantity: 4,
		blueprint_id: 1000 + seller,
		...extra
	});
	const rows = [
		offer(pa, 1, 300),
		offer(pb, 1, 200),
		offer(pa, 2, 250),
		offer(pa, 3, 10), // no shipping: left out
		offer(pa, 2, 50, { condition: 3 }), // Moderately Played
		offer(pa, 2, 40, { foil: true })
	];
	await ctx.sql`INSERT INTO cardtrader_offers ${ctx.sql(rows)}`;
	await ctx.sql`
		INSERT INTO import_runs (kind, status, finished_at) VALUES ('cardtrader', 'succeeded', '2026-10-28T05:40:00Z')`;
});

describe('loadCandidates', () => {
	it('le offerte delle stampe della carta che passano i filtri, senza i venditori senza spedizioni', async () => {
		const { ctx, index } = seeded();
		const c = await loadCandidates(ctx.sql, index, [a.oracleId, b.oracleId], filters());
		expect(
			c.offers.map((o) => [o.cardKey === a.oracleId ? 'a' : 'b', o.sellerId, o.price])
		).toEqual([
			['b', 1, 200],
			['a', 2, 250],
			['a', 1, 300]
		]);
		expect(c.noShipping).toBe(1);
		expect([...c.sellers.keys()].sort()).toEqual([1, 2]);
		expect(c.sellers.get(1)?.methods).toEqual(flat(500));
	});

	it('condizione, foil, lingue e paesi', async () => {
		const { ctx, index } = seeded();
		const load = (over: Partial<BuyFilters>) =>
			loadCandidates(ctx.sql, index, [a.oracleId], filters(over));
		expect((await load({ minCondition: 3 })).offers.map((o) => o.price)).toEqual([50, 250, 300]);
		expect((await load({ foil: 'only' })).offers.map((o) => o.price)).toEqual([40]);
		expect((await load({ foil: 'any' })).offers.map((o) => o.price)).toEqual([40, 250, 300]);
		expect((await load({ countries: ['IT'] })).offers.map((o) => o.sellerId)).toEqual([1]);
		expect((await load({ langs: ['ja'] })).offers).toEqual([]);
	});
});

describe('runBuy', () => {
	it('il carrello migliore, i confronti e le righe per la pagina', async () => {
		const out = await runBuy(deps(), `1 ${a.name}\n1 ${b.name}\nCarta che non esiste`, filters());
		expect(out.status).toBe('ok');
		if (out.status !== 'ok') return;
		const r = out.result;
		expect(out.unresolved).toEqual(['Carta che non esiste']);
		// all from seller 1: 300 + 200 + 500; card by card: 250 + 500 + 200 + 500
		expect(r.best).toMatchObject({
			total: 1000,
			cards: 500,
			shipping: 500,
			parcels: 1,
			missing: 0
		});
		expect(r.naive).toMatchObject({ total: 1450, parcels: 2 });
		expect(r.single).toMatchObject({ seller: 'seller-1', total: 1000, missing: 0 });
		expect(r.zero).toEqual({ cards: 500, missing: 0 });
		expect(r.noShipping).toBe(1);
		expect(r.offersDate).toBe('2026-10-28T05:40:00.000Z');
		const [parcel] = r.best.parcelList;
		expect(parcel.seller).toEqual({ username: 'seller-1', country: 'IT', pro: true, zero: true });
		expect(parcel.method).toEqual({ name: 'Posta', tracked: true, days: [2, 5] });
		expect(parcel.items.map((i) => [i.name, i.lang, i.price, i.copies, i.href])).toEqual(
			[
				[a.name, 'en', 300, 1, 'https://www.cardtrader.com/cards/1001'],
				[b.name, 'en', 200, 1, 'https://www.cardtrader.com/cards/1001']
			].sort((x, y) => String(x[0]).localeCompare(String(y[0])))
		);
	});

	it('copie scoperte, budget superato e parametri di affiliazione', async () => {
		const out = await runBuy(
			deps({ affiliate: 'ref=tapped' }),
			`9 ${a.name}`,
			filters({ budget: 1000 })
		);
		if (out.status !== 'ok') throw new Error(out.status);
		// 8 copies on sale (4 + 4)
		expect(out.result.best.unfilled).toEqual([{ name: a.name, copies: 1 }]);
		expect(out.result.overBudget).toBe(out.result.best.total - 1000);
		expect(out.result.best.parcelList[0].items[0].href).toMatch(/\?ref=tapped$/);
	});

	it('lista vuota, troppo lunga, troppe carte, indice in caricamento', async () => {
		expect(await runBuy(deps(), 'Niente di riconoscibile', filters())).toEqual({
			status: 'empty',
			unresolved: ['Niente di riconoscibile']
		});
		expect((await runBuy(deps(), 'x'.repeat(60 * 1024), filters())).status).toBe('too-long');
		expect(
			await runBuy(deps(), `200 ${a.name}\n${BUY_LIMITS.copies - 199} ${b.name}`, filters())
		).toEqual({
			status: 'too-many',
			cards: 2,
			copies: BUY_LIMITS.copies + 1
		});
		expect(await runBuy(deps({ index: null }), `1 ${a.name}`, filters())).toEqual({
			status: 'loading'
		});
	});

	it('senza offerte salvate lo dice, invece di non trovare nessuna carta', async () => {
		const { ctx } = seeded();
		const rollback = new Error('rollback');
		let outcome: unknown;
		await ctx.sql
			.begin(async (tx) => {
				await tx`DELETE FROM cardtrader_offers`;
				outcome = await runBuy(
					deps({ sql: tx as unknown as typeof ctx.sql }),
					`1 ${a.name}`,
					filters()
				);
				throw rollback;
			})
			.catch((e) => {
				if (e !== rollback) throw e;
			});
		expect(outcome).toEqual({ status: 'no-offers' });
	});

	it('al massimo 20 ottimizzazioni per IP ogni 10 minuti', async () => {
		const same = deps({ now: 1_000 });
		for (let i = 0; i < BUY_LIMITS.perWindow; i++) {
			expect((await runBuy(same, `1 ${a.name}`, filters())).status).toBe('ok');
		}
		expect((await runBuy(same, `1 ${a.name}`, filters())).status).toBe('limited');
	});
});

describe('deckBuyList', () => {
	it('le carte del deck; per il proprietario con una collezione solo le mancanti; il privato di altri no', async () => {
		const { ctx, index } = seeded();
		const [owner] = await ctx.sql<{ id: string }[]>`
			INSERT INTO users (display_name) VALUES ('Owner') RETURNING id`;
		const [other] = await ctx.sql<{ id: string }[]>`
			INSERT INTO users (display_name) VALUES ('Other') RETURNING id`;
		await ctx.sql`
			INSERT INTO decks (id, user_id, name, visibility) VALUES ('BuyDeck001', ${owner.id}, 'Il mio deck', 'private')`;
		await ctx.sql`
			INSERT INTO deck_cards (deck_id, board, oracle_id, card_name, quantity) VALUES
				('BuyDeck001', 'main', ${a.oracleId}, ${a.name}, 3),
				('BuyDeck001', 'side', ${b.oracleId}, ${b.name}, 1),
				('BuyDeck001', 'maybe', ${b.oracleId}, ${b.name}, 5)`;

		expect(await deckBuyList(ctx.db, index, 'BuyDeck001', other.id)).toBeNull();
		expect(await deckBuyList(ctx.db, index, 'BuyDeck001', null)).toBeNull();
		expect(await deckBuyList(ctx.db, index, 'BuyDeck001', owner.id)).toEqual({
			name: 'Il mio deck',
			text: `3 ${a.name}\n1 ${b.name}`,
			missingOnly: false
		});

		await ctx.sql`
			INSERT INTO collection_items (user_id, printing_id, oracle_id, card_name, finish, lang, quantity)
			VALUES (${owner.id}, ${english(a).id}, ${a.oracleId}, ${a.name}, 'nonfoil', 'en', 2)`;
		expect(await deckBuyList(ctx.db, index, 'BuyDeck001', owner.id)).toEqual({
			name: 'Il mio deck',
			text: `1 ${a.name}\n1 ${b.name}`,
			missingOnly: true
		});

		await ctx.sql`UPDATE decks SET visibility = 'public' WHERE id = 'BuyDeck001'`;
		expect((await deckBuyList(ctx.db, index, 'BuyDeck001', other.id))?.text).toBe(
			`3 ${a.name}\n1 ${b.name}`
		);
	});
});
