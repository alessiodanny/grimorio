import { describe, expect, it } from 'vitest';
import { signIn } from '../../src/lib/server/auth/users.ts';
import type { Db } from '../../src/lib/server/db/client.ts';
import {
	cleanDeckInput,
	copyDeck,
	createDeck,
	deleteDeck,
	getDeckForViewer,
	listDecks,
	moveCard,
	recentDecks,
	replaceCards,
	setCard,
	updateDeck,
	type NewDeckCard
} from '../../src/lib/server/deck/repo.ts';
import { DECK_LIMITS } from '../../src/lib/server/deck/limits.ts';
import { withTestDb, type TestDbContext } from './setup';

const BOLT = '11111111-1111-4111-8111-111111111111';
const GOYF = '22222222-2222-4222-8222-222222222222';

async function user(ctx: TestDbContext, id: string) {
	const r = await signIn(ctx.db as Db, 'fake', { id, name: id }, null, 'Player');
	if (!('userId' in r)) throw new Error('no user');
	return r.userId;
}

const card = (
	oracleId: string,
	quantity: number,
	board: NewDeckCard['board'] = 'main'
): NewDeckCard => ({
	board,
	oracleId,
	printingId: null,
	cardName: oracleId === BOLT ? 'Lightning Bolt' : 'Tarmogoyf',
	quantity
});

const rows = async (ctx: TestDbContext, deckId: string) =>
	(
		await ctx.sql<{ board: string; card_name: string; quantity: number }[]>`
			SELECT board, card_name, quantity FROM deck_cards WHERE deck_id = ${deckId} ORDER BY board, card_name`
	).map((r) => `${r.board} ${r.quantity} ${r.card_name}`);

describe('deck repository', () => {
	it('cleans the deck fields', () => {
		expect(cleanDeckInput({ name: '  Burn  ', format: 'modern', extra: 1 })).toEqual({
			ok: true,
			value: { name: 'Burn', format: 'modern' }
		});
		expect(cleanDeckInput({ name: '' })).toEqual({ ok: false, field: 'name' });
		expect(cleanDeckInput({ format: 'chess' })).toEqual({ ok: false, field: 'format' });
		expect(cleanDeckInput({ format: '' })).toEqual({ ok: true, value: { format: null } });
		expect(cleanDeckInput({ visibility: 'unlisted' })).toEqual({ ok: false, field: 'visibility' });
		expect(cleanDeckInput({ description: 'x'.repeat(5001) })).toEqual({
			ok: false,
			field: 'description'
		});
		expect(cleanDeckInput({ coverOracleId: 'nope' })).toEqual({
			ok: false,
			field: 'coverOracleId'
		});
	});

	it('creates, lists, updates and deletes decks of their owner only', async () => {
		await withTestDb(async (ctx) => {
			const db = ctx.db as Db;
			const alice = await user(ctx, 'alice');
			const bob = await user(ctx, 'bob');
			const deck = await createDeck(db, alice, { name: 'Burn', format: 'modern' }, [
				card(BOLT, 4),
				card(BOLT, 2)
			]);
			if (deck === 'limit') throw new Error('limit');
			expect(deck.id).toMatch(/^[0-9A-Za-z]{10}$/);
			expect(await rows(ctx, deck.id)).toEqual(['main 6 Lightning Bolt']);

			expect(await updateDeck(db, bob, deck.id, { name: 'Mine now' })).toBeNull();
			expect(await deleteDeck(db, bob, deck.id)).toBe(false);
			expect((await updateDeck(db, alice, deck.id, { visibility: 'public' }))?.visibility).toBe(
				'public'
			);
			expect((await listDecks(db, alice)).map((d) => [d.deck.name, d.cards.length])).toEqual([
				['Burn', 1]
			]);
			expect(await listDecks(db, bob)).toEqual([]);
			expect(await recentDecks(db, alice)).toEqual([{ id: deck.id, name: 'Burn' }]);
			expect(await deleteDeck(db, alice, deck.id)).toBe(true);
			expect(await listDecks(db, alice)).toEqual([]);
		});
	});

	it('shows private decks to their owner only, public ones to everyone', async () => {
		await withTestDb(async (ctx) => {
			const db = ctx.db as Db;
			const alice = await user(ctx, 'alice');
			const bob = await user(ctx, 'bob');
			const deck = (await createDeck(db, alice, { name: 'Secret' })) as { id: string };
			expect(await getDeckForViewer(db, deck.id, null)).toBeNull();
			expect(await getDeckForViewer(db, deck.id, bob)).toBeNull();
			expect(await getDeckForViewer(db, deck.id, alice)).toMatchObject({
				isOwner: true,
				owner: { displayName: 'alice' }
			});
			await updateDeck(db, alice, deck.id, { visibility: 'public' });
			expect(await getDeckForViewer(db, deck.id, null)).toMatchObject({ isOwner: false });
			expect(await getDeckForViewer(db, deck.id, bob)).toMatchObject({ isOwner: false });
		});
	});

	it('sets, adds, removes and moves cards, touching the deck', async () => {
		await withTestDb(async (ctx) => {
			const db = ctx.db as Db;
			const alice = await user(ctx, 'alice');
			const bob = await user(ctx, 'bob');
			const deck = (await createDeck(db, alice, { name: 'Burn' })) as {
				id: string;
				updatedAt: Date;
			};
			expect(await setCard(db, alice, deck.id, card(BOLT, 3))).toEqual({
				result: 'ok',
				quantity: 3
			});
			expect(await setCard(db, alice, deck.id, card(BOLT, 1), { add: true })).toEqual({
				result: 'ok',
				quantity: 4
			});
			expect(await setCard(db, alice, deck.id, card(GOYF, 2, 'side'))).toEqual({
				result: 'ok',
				quantity: 2
			});
			expect(await setCard(db, bob, deck.id, card(BOLT, 9))).toEqual({ result: 'not-found' });
			expect(await moveCard(db, bob, deck.id, { oracleId: BOLT, from: 'main', to: 'side' })).toBe(
				'not-found'
			);
			expect(await rows(ctx, deck.id)).toEqual(['main 4 Lightning Bolt', 'side 2 Tarmogoyf']);

			await setCard(db, alice, deck.id, card(GOYF, 1));
			expect(await moveCard(db, alice, deck.id, { oracleId: GOYF, from: 'side', to: 'main' })).toBe(
				'ok'
			);
			expect(
				await moveCard(db, alice, deck.id, { oracleId: BOLT, from: 'main', to: 'maybe' })
			).toBe('ok');
			expect(await rows(ctx, deck.id)).toEqual(['main 3 Tarmogoyf', 'maybe 4 Lightning Bolt']);
			expect(await setCard(db, alice, deck.id, card(GOYF, 0))).toEqual({
				result: 'ok',
				quantity: 0
			});
			expect(await rows(ctx, deck.id)).toEqual(['maybe 4 Lightning Bolt']);

			const [{ updated_at }] = await ctx.sql`SELECT updated_at FROM decks WHERE id = ${deck.id}`;
			expect(new Date(updated_at).getTime()).toBeGreaterThan(deck.updatedAt.getTime());
		});
	});

	it('keeps the chosen printing when copies are added without one', async () => {
		await withTestDb(async (ctx) => {
			const db = ctx.db as Db;
			const alice = await user(ctx, 'alice');
			const deck = (await createDeck(db, alice, { name: 'Burn' })) as { id: string };
			const printing = '33333333-3333-4333-8333-333333333333';
			await setCard(db, alice, deck.id, { ...card(BOLT, 1), printingId: printing });
			await setCard(db, alice, deck.id, card(BOLT, 1), { add: true });
			const [{ printing_id }] = await ctx.sql`SELECT printing_id FROM deck_cards`;
			expect(printing_id).toBe(printing);
		});
	});

	it('enforces the limits', async () => {
		await withTestDb(async (ctx) => {
			const db = ctx.db as Db;
			const alice = await user(ctx, 'alice');
			const deck = (await createDeck(db, alice, { name: 'Big' })) as { id: string };
			expect(await setCard(db, alice, deck.id, card(BOLT, 251))).toEqual({ result: 'limit' });
			await setCard(db, alice, deck.id, card(BOLT, 250));
			expect(await setCard(db, alice, deck.id, card(BOLT, 1), { add: true })).toEqual({
				result: 'limit'
			});
			await setCard(db, alice, deck.id, card(BOLT, 1, 'side'));
			expect(await moveCard(db, alice, deck.id, { oracleId: BOLT, from: 'side', to: 'main' })).toBe(
				'limit'
			);

			const many = Array.from({ length: DECK_LIMITS.rowsPerDeck + 1 }, (_, i) => ({
				...card(BOLT, 1),
				oracleId: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`
			}));
			expect(await replaceCards(db, alice, deck.id, many)).toBe('limit');
			expect(await replaceCards(db, alice, deck.id, many.slice(1))).toBe('ok');
			expect(await setCard(db, alice, deck.id, card(GOYF, 1))).toEqual({ result: 'limit' });

			await ctx.sql`
				INSERT INTO decks (id, user_id, name)
				SELECT lpad(n::text, 10, '0'), ${alice}, 'd' || n FROM generate_series(1, ${DECK_LIMITS.decksPerUser - 1}) n`;
			expect(await createDeck(db, alice, { name: 'One too many' })).toBe('limit');
		});
	});

	it('copies public decks of others and own decks, never private decks of others', async () => {
		await withTestDb(async (ctx) => {
			const db = ctx.db as Db;
			const alice = await user(ctx, 'alice');
			const bob = await user(ctx, 'bob');
			const deck = (await createDeck(db, alice, { name: 'Burn', format: 'modern' }, [
				card(BOLT, 4)
			])) as { id: string };
			expect(await copyDeck(db, bob, deck.id, 'Burn (copy)')).toBeNull();
			await updateDeck(db, alice, deck.id, { visibility: 'public' });
			const copy = await copyDeck(db, bob, deck.id, 'Burn (copy)');
			if (!copy || copy === 'limit') throw new Error('no copy');
			expect(copy).toMatchObject({
				name: 'Burn (copy)',
				format: 'modern',
				visibility: 'private',
				userId: bob
			});
			expect(await rows(ctx, copy.id)).toEqual(['main 4 Lightning Bolt']);
		});
	});
});
