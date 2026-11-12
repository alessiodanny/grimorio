import { describe, expect, it } from 'vitest';
import { communityDecks, readCommunityFilters } from '../../src/lib/server/pages/community.ts';
import { useSeededDb } from './seed';

const seeded = useSeededDb();

describe('communityDecks', () => {
	it('public decks with cards, filtered by format, tag, colours and price, newest first', async () => {
		const { ctx, index } = seeded();
		const card = (name: string) => index.cards.find((c) => c.name === name)!;
		const bolt = card('Lightning Bolt');
		const counter = card('Counterspell');
		for (const c of [bolt, counter]) c.printings.forEach((p) => (p.cm = c === bolt ? 1 : 2));
		const [{ id: anna }] = await ctx.sql<{ id: string }[]>`
			INSERT INTO users (display_name) VALUES ('Anna') RETURNING id`;
		const deck = async (
			id: string,
			visibility: string,
			format: string | null,
			tags: string[],
			cards: Array<[{ oracleId: string; name: string }, number]>,
			updated: string
		) => {
			await ctx.sql`
				INSERT INTO decks (id, user_id, name, format, visibility, tags, updated_at)
				VALUES (${id}, ${anna}, ${id}, ${format}, ${visibility}, ${tags}, ${updated})`;
			for (const [c, n] of cards)
				await ctx.sql`
					INSERT INTO deck_cards (deck_id, board, oracle_id, card_name, quantity)
					VALUES (${id}, 'main', ${c.oracleId}, ${c.name}, ${n})`;
		};
		await deck('PubRed0001', 'public', 'modern', ['burn'], [[bolt, 4]], '2026-11-10');
		await deck('PubBlue001', 'public', 'legacy', ['control'], [[counter, 4]], '2026-11-11');
		await deck('PubEmpty01', 'public', 'modern', [], [], '2026-11-12');
		await deck('Private001', 'private', 'modern', ['burn'], [[bolt, 4]], '2026-11-12');

		const ids = async (query: string) =>
			(
				await communityDecks(ctx.db, index, readCommunityFilters(new URLSearchParams(query)))
			).items.map((d) => d.id);
		expect(await ids('')).toEqual(['PubBlue001', 'PubRed0001']);
		expect(await ids('format=modern')).toEqual(['PubRed0001']);
		expect(await ids('tag=control')).toEqual(['PubBlue001']);
		expect(await ids('c=R')).toEqual(['PubRed0001']);
		expect(await ids('max=5')).toEqual(['PubRed0001']);
		expect(await ids('sort=cheap')).toEqual(['PubRed0001', 'PubBlue001']);

		const [red] = (
			await communityDecks(ctx.db, index, readCommunityFilters(new URLSearchParams('c=R')))
		).items;
		expect(red).toMatchObject({
			author: 'Anna',
			identity: 'R',
			count: 4,
			price: 4,
			tags: ['burn']
		});
		const paged = await communityDecks(
			ctx.db,
			index,
			readCommunityFilters(new URLSearchParams('page=2')),
			1
		);
		expect(paged).toMatchObject({ total: 2, pages: 2 });
		expect(paged.items.map((d) => d.id)).toEqual(['PubRed0001']);
	});

	it('the database refuses unknown tags and more than three', async () => {
		const { ctx } = seeded();
		const [{ id }] = await ctx.sql<{ id: string }[]>`
			INSERT INTO users (display_name) VALUES ('Bruno') RETURNING id`;
		await expect(
			ctx.sql`INSERT INTO decks (id, user_id, name, tags) VALUES ('TagsBad001', ${id}, 'x', ${['goodstuff']})`
		).rejects.toThrow();
		await expect(
			ctx.sql`INSERT INTO decks (id, user_id, name, tags) VALUES ('TagsBad002', ${id}, 'x', ${['aggro', 'burn', 'combo', 'mill']})`
		).rejects.toThrow();
	});
});
