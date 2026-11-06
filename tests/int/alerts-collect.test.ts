import { describe, expect, it } from 'vitest';
import { collectNotifications } from '../../src/lib/server/alerts/collect.ts';
import { withTestDb, type TestDbContext } from './setup';

const NOW = new Date('2026-11-06T07:00:00Z');

async function user(ctx: TestDbContext, name: string) {
	const [{ id }] = await ctx.sql<
		{ id: string }[]
	>`INSERT INTO users (display_name) VALUES (${name}) RETURNING id`;
	return id;
}

async function wish(ctx: TestDbContext, userId: string, triggeredAt: string | null) {
	const [{ id }] = await ctx.sql<{ id: number }[]>`
		INSERT INTO wishlist_items (user_id, oracle_id, foil, card_name, below_cents, price_cents, triggered, triggered_at)
		VALUES (${userId}, gen_random_uuid(), false, 'Lightning Bolt', 200, 180, ${triggeredAt !== null}, ${triggeredAt}::timestamptz)
		RETURNING id`;
	return id;
}

const card = (n: number) => ({
	oracleId: `o${n}`,
	name: `Card ${n}`,
	set: 's',
	cn: String(n),
	lang: 'en'
});

async function search(ctx: TestDbContext, userId: string, newCount: number) {
	const cards = Array.from({ length: newCount }, (_, i) => card(i + 1));
	const [{ id }] = await ctx.sql<{ id: number }[]>`
		INSERT INTO saved_searches (user_id, name, query, alert, new_count, new_cards, new_at)
		VALUES (${userId}, 'Draghi rossi', 't:dragon', true, ${newCount}, ${JSON.stringify(cards)}::jsonb, now())
		RETURNING id`;
	return id;
}

const alerts = (ctx: TestDbContext, userId: string) =>
	ctx.sql<{ kind: string; payload: Record<string, unknown> }[]>`
		SELECT kind, payload FROM notifications WHERE user_id = ${userId} ORDER BY id`;

describe('collectNotifications (fase 10 §7)', () => {
	it('a fired threshold becomes one alert; run again, no duplicate; fired again, a new one', async () => {
		await withTestDb(async (ctx) => {
			const alice = await user(ctx, 'alice');
			const id = await wish(ctx, alice, '2026-11-06T06:40:00Z');
			expect(await collectNotifications(ctx.sql, NOW)).toEqual({
				wishlist: 1,
				searches: 0,
				users: [alice]
			});
			expect(await alerts(ctx, alice)).toEqual([
				{
					kind: 'wishlist',
					payload: {
						kind: 'wishlist',
						wishId: id,
						name: 'Lightning Bolt',
						priceCents: 180,
						anyPrinting: true,
						set: null,
						cn: null
					}
				}
			]);
			expect(await collectNotifications(ctx.sql, NOW)).toEqual({
				wishlist: 0,
				searches: 0,
				users: []
			});
			await ctx.sql`UPDATE wishlist_items SET triggered_at = '2026-11-08T06:40:00Z', price_cents = 150`;
			expect((await collectNotifications(ctx.sql, NOW)).wishlist).toBe(1);
			expect(await alerts(ctx, alice)).toHaveLength(2);
		});
	});

	it('a saved search: one alert with the cards found since the last one', async () => {
		await withTestDb(async (ctx) => {
			const alice = await user(ctx, 'alice');
			const id = await search(ctx, alice, 3);
			await collectNotifications(ctx.sql, NOW);
			await ctx.sql`
				UPDATE saved_searches SET new_count = 5,
					new_cards = ${JSON.stringify([1, 2, 3, 4, 5].map(card))}::jsonb WHERE id = ${id}`;
			expect((await collectNotifications(ctx.sql, NOW)).searches).toBe(1);
			const [first, second] = await alerts(ctx, alice);
			expect(first.payload).toMatchObject({
				kind: 'search',
				searchId: id,
				name: 'Draghi rossi',
				count: 3
			});
			expect(second.payload).toMatchObject({ count: 2, cards: [card(4), card(5)] });
			// «Ho visto», then one more card
			await ctx.sql`
				UPDATE saved_searches SET new_count = 1, notified_count = 0, new_cards = ${JSON.stringify([card(9)])}::jsonb`;
			await collectNotifications(ctx.sql, NOW);
			expect((await alerts(ctx, alice))[2].payload).toMatchObject({ count: 1, cards: [card(9)] });
		});
	});

	it('a kind turned off makes no alert and no backlog', async () => {
		await withTestDb(async (ctx) => {
			const alice = await user(ctx, 'alice');
			await ctx.sql`UPDATE users SET alerts_wishlist = false, alerts_searches = false`;
			await wish(ctx, alice, '2026-11-06T06:40:00Z');
			await search(ctx, alice, 2);
			expect(await collectNotifications(ctx.sql, NOW)).toEqual({
				wishlist: 0,
				searches: 0,
				users: []
			});
			await ctx.sql`UPDATE users SET alerts_wishlist = true, alerts_searches = true`;
			expect(await collectNotifications(ctx.sql, NOW)).toEqual({
				wishlist: 0,
				searches: 0,
				users: []
			});
			expect(await alerts(ctx, alice)).toEqual([]);
		});
	});

	it('a threshold that never fired, or one re-armed and not fired again, makes nothing', async () => {
		await withTestDb(async (ctx) => {
			const alice = await user(ctx, 'alice');
			await wish(ctx, alice, null);
			await wish(ctx, alice, '2026-11-01T06:40:00Z');
			await collectNotifications(ctx.sql, NOW);
			await ctx.sql`UPDATE wishlist_items SET triggered = false`; // re-armed
			expect((await collectNotifications(ctx.sql, NOW)).wishlist).toBe(0);
			expect(await alerts(ctx, alice)).toHaveLength(1);
		});
	});
});
