import { beforeAll, describe, expect, it } from 'vitest';
import type { IndexedCard } from '../../src/lib/query/types.ts';
import { budgetView, readBudgetParams, saveBudgetDeck } from '../../src/lib/server/budget/run.ts';
import { useSeededDb } from './seed';

const seeded = useSeededDb();

let cryptic: IndexedCard;
let counterspell: IndexedCard;
let fireIce: IndexedCard;
let brainstorm: IndexedCard;
let island: IndexedCard;
let owner: string;
let other: string;

const card = (name: string) => {
	const found = seeded().index.cards.find((c) => c.name === name);
	if (!found) throw new Error(name);
	return found;
};
/** Cardmarket low of every printing: the fixtures have no prices. */
const price = (c: IndexedCard, euro: number) => c.printings.forEach((p) => (p.cm = euro));
const params = (query = '') => readBudgetParams(new URLSearchParams(query));

beforeAll(async () => {
	const { ctx } = seeded();
	cryptic = card('Cryptic Command');
	counterspell = card('Counterspell');
	fireIce = card('Fire // Ice');
	brainstorm = card('Brainstorm');
	island = card('Island');
	// before the first request: the model is built from these prices
	price(cryptic, 20);
	price(counterspell, 0.3);
	price(fireIce, 5);
	price(brainstorm, 0.1);
	price(island, 0.02);

	[{ id: owner }] = await ctx.sql<{ id: string }[]>`
		INSERT INTO users (display_name) VALUES ('Owner') RETURNING id`;
	[{ id: other }] = await ctx.sql<{ id: string }[]>`
		INSERT INTO users (display_name) VALUES ('Other') RETURNING id`;
	await ctx.sql`
		INSERT INTO decks (id, user_id, name, format, visibility)
		VALUES ('BudgetDk01', ${owner}, 'Blu', 'modern', 'public')`;
	await ctx.sql`
		INSERT INTO deck_cards (deck_id, board, oracle_id, card_name, quantity) VALUES
			('BudgetDk01', 'main', ${cryptic.oracleId}, 'Cryptic Command', 4),
			('BudgetDk01', 'main', ${fireIce.oracleId}, 'Fire // Ice', 4),
			('BudgetDk01', 'main', ${brainstorm.oracleId}, 'Brainstorm', 4),
			('BudgetDk01', 'main', ${island.oracleId}, 'Island', 48)`;
	const printing = cryptic.printings.find((p) => !p.digital)!;
	await ctx.sql`
		INSERT INTO collection_items (user_id, printing_id, oracle_id, card_name, finish, lang, quantity)
		VALUES (${owner}, ${printing.id}, ${cryptic.oracleId}, 'Cryptic Command', 'nonfoil', 'en', 2)`;
});

describe('readBudgetParams', () => {
	it('a budget in euro, else a reduction in percent (50 by default), and a known format', () => {
		expect(params('budget=12,50')).toEqual({ cap: { kind: 'budget', cents: 1250 }, format: null });
		expect(params('reduce=30&format=modern')).toEqual({
			cap: { kind: 'reduce', percent: 30 },
			format: 'modern'
		});
		expect(params('reduce=95&format=nope')).toEqual({
			cap: { kind: 'reduce', percent: 50 },
			format: null
		});
		expect(params('budget=abc&reduce=20').cap).toEqual({ kind: 'reduce', percent: 20 });
	});
});

describe('budgetView', () => {
	it('spending of the copies to buy, alternatives and the proposal for the cap', async () => {
		const { ctx, index } = seeded();
		const view = (await budgetView(ctx.db, index, 'BudgetDk01', owner, params('reduce=50')))!;
		// owned: 2 Cryptic Command; basic lands never count
		expect(view.before).toBe(2 * 2000 + 4 * 500 + 4 * 10);
		expect(view.capCents).toBe(Math.round(view.before / 2));
		const crypticRow = view.rows.find((r) => r.oracleId === cryptic.oracleId)!;
		expect(crypticRow).toMatchObject({ toBuy: 2, owned: 2, price: 2000 });
		expect(crypticRow.alternatives.map((a) => a.facts.name)).toContain('Counterspell');
		expect(view.reached).toBe(true);
		expect(view.after).toBeLessThanOrEqual(view.capCents);
		expect(view.rows.filter((r) => r.proposed).length).toBeGreaterThan(0);
		expect(view.rows.every((r) => r.facts.name !== 'Island')).toBe(true);
		expect(view.owned).toEqual({ [cryptic.oracleId]: 2 });
	});

	it('for another viewer, no collection: every copy is to buy', async () => {
		const { ctx, index } = seeded();
		const view = (await budgetView(ctx.db, index, 'BudgetDk01', other, params()))!;
		expect(view.owned).toBeNull();
		expect(view.before).toBe(4 * 2000 + 4 * 500 + 4 * 10);
	});

	it('a private deck of someone else does not exist; a deck without a format asks for one', async () => {
		const { ctx, index } = seeded();
		await ctx.sql`UPDATE decks SET visibility = 'private', format = NULL WHERE id = 'BudgetDk01'`;
		try {
			expect(await budgetView(ctx.db, index, 'BudgetDk01', other, params())).toBeNull();
			const noFormat = (await budgetView(ctx.db, index, 'BudgetDk01', owner, params()))!;
			expect(noFormat.format).toBeNull();
			expect(noFormat.rows).toEqual([]);
			const chosen = (await budgetView(
				ctx.db,
				index,
				'BudgetDk01',
				owner,
				params('format=modern')
			))!;
			expect(chosen.format).toBe('modern');
			expect(chosen.rows.length).toBeGreaterThan(0);
		} finally {
			await ctx.sql`UPDATE decks SET visibility = 'public', format = 'modern' WHERE id = 'BudgetDk01'`;
		}
	});
});

describe('saveBudgetDeck', () => {
	const swap = (...pairs: Array<[IndexedCard, IndexedCard]>) =>
		new Map(pairs.map(([a, b]) => [a.oracleId, b.oracleId]));

	it('a new private deck: owned copies stay, the copies to buy become the alternative', async () => {
		const { ctx, index } = seeded();
		const saved = await saveBudgetDeck(
			ctx.db,
			index,
			'BudgetDk01',
			owner,
			null,
			swap([cryptic, counterspell]),
			(name) => `${name} (budget)`
		);
		expect(saved.status).toBe('ok');
		if (saved.status !== 'ok') return;
		expect(saved.deck).toMatchObject({
			name: 'Blu (budget)',
			format: 'modern',
			visibility: 'private'
		});
		const rows = await ctx.sql<{ card_name: string; quantity: number }[]>`
			SELECT card_name, quantity FROM deck_cards WHERE deck_id = ${saved.deck.id} ORDER BY card_name`;
		expect(rows.map((r) => [r.card_name, r.quantity])).toEqual([
			['Brainstorm', 4],
			['Counterspell', 2],
			['Cryptic Command', 2],
			['Fire // Ice', 4],
			['Island', 48]
		]);
	});

	it('refuses what is not an alternative, and a result with a new legality problem', async () => {
		const { ctx, index } = seeded();
		const save = (swaps: Map<string, string>, viewer = owner) =>
			saveBudgetDeck(ctx.db, index, 'BudgetDk01', viewer, null, swaps, () => 'x');
		// not cheaper / a basic land / not in the deck
		expect((await save(swap([counterspell, brainstorm]))).status).toBe('invalid');
		expect((await save(swap([island, brainstorm]))).status).toBe('invalid');
		expect((await save(swap([brainstorm, island]))).status).toBe('invalid');
		// 2 + 4 Counterspell: too many copies for modern
		const illegal = await save(swap([cryptic, counterspell], [fireIce, counterspell]));
		expect(illegal).toEqual({
			status: 'illegal',
			problems: [{ code: 'too-many-copies', name: 'Counterspell', count: 6, max: 4 }]
		});
		expect((await save(new Map())).status).toBe('invalid');
	});
});
