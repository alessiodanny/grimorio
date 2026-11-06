import { describe, expect, it } from 'vitest';
import { deleteUser } from '../../src/lib/server/auth/users.ts';
import type { Db } from '../../src/lib/server/db/client.ts';
import {
	listWishlist,
	removeWish,
	saveWish,
	updateThresholds,
	wishesOfOracle,
	type WishInput
} from '../../src/lib/server/wishlist/repo.ts';
import { WISHLIST_LIMITS } from '../../src/lib/server/wishlist/limits.ts';
import { withTestDb, type TestDbContext } from './setup';

const BOLT = '11111111-1111-4111-8111-111111111111';
const BOLT_M10 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

async function user(ctx: TestDbContext, name: string) {
	const [{ id }] = await ctx.sql<
		{ id: string }[]
	>`INSERT INTO users (display_name) VALUES (${name}) RETURNING id`;
	return id;
}

const wish = (over: Partial<WishInput> = {}): WishInput => ({
	oracleId: BOLT,
	printingId: BOLT_M10,
	foil: false,
	cardName: 'Lightning Bolt',
	belowCents: 200,
	dropPercent: null,
	baseCents: 300,
	...over
});

describe('wishlist repository', () => {
	it('one row per card, printing (or any) and finish: saving again updates it', async () => {
		await withTestDb(async (ctx) => {
			const db = ctx.db as Db;
			const alice = await user(ctx, 'alice');
			const first = await saveWish(db, alice, wish());
			await ctx.sql`UPDATE wishlist_items SET triggered = true`;
			const again = await saveWish(
				db,
				alice,
				wish({ belowCents: 150, dropPercent: 20, baseCents: 999 })
			);
			expect(again).toEqual(first);
			const [row] = await listWishlist(db, alice);
			expect(row).toMatchObject({
				belowCents: 150,
				dropPercent: 20,
				baseCents: 300, // the drop is measured from when the card was added
				triggered: false // new thresholds: armed again
			});

			const any1 = await saveWish(db, alice, wish({ printingId: null }));
			const any2 = await saveWish(db, alice, wish({ printingId: null, belowCents: 100 }));
			expect(any2).toEqual(any1);
			await saveWish(db, alice, wish({ printingId: null, foil: true }));
			expect(await listWishlist(db, alice)).toHaveLength(3);
			expect(await wishesOfOracle(db, alice, BOLT)).toHaveLength(3);
		});
	});

	it('saving the same thresholds again does not arm the alert again; changing them does', async () => {
		await withTestDb(async (ctx) => {
			const db = ctx.db as Db;
			const alice = await user(ctx, 'alice');
			const saved = await saveWish(db, alice, wish());
			if (saved.result !== 'ok') throw new Error('limit');
			await ctx.sql`UPDATE wishlist_items SET triggered = true`;
			await saveWish(db, alice, wish());
			expect((await listWishlist(db, alice))[0].triggered).toBe(true);
			expect(
				await updateThresholds(db, alice, saved.id, { belowCents: 200, dropPercent: null })
			).toBe(true);
			expect((await listWishlist(db, alice))[0].triggered).toBe(true);
			await updateThresholds(db, alice, saved.id, { belowCents: 150, dropPercent: null });
			expect((await listWishlist(db, alice))[0].triggered).toBe(false);
		});
	});

	it('a base price that was missing is filled by a later save', async () => {
		await withTestDb(async (ctx) => {
			const db = ctx.db as Db;
			const alice = await user(ctx, 'alice');
			await saveWish(db, alice, wish({ baseCents: null }));
			await saveWish(db, alice, wish({ baseCents: 250 }));
			expect((await listWishlist(db, alice))[0].baseCents).toBe(250);
		});
	});

	it("at most 200 cards; removing only one's own; the list goes with the account", async () => {
		await withTestDb(async (ctx) => {
			const db = ctx.db as Db;
			const alice = await user(ctx, 'alice');
			const bob = await user(ctx, 'bob');
			await ctx.sql`
				INSERT INTO wishlist_items (user_id, oracle_id, foil, card_name)
				SELECT ${alice}, gen_random_uuid(), false, 'Card ' || n
				FROM generate_series(1, ${WISHLIST_LIMITS.items}) AS n`;
			expect(await saveWish(db, alice, wish())).toEqual({ result: 'limit' });
			const saved = await saveWish(db, bob, wish());
			if (saved.result !== 'ok') throw new Error('limit');
			expect(await removeWish(db, alice, saved.id)).toBe(false);
			expect(await removeWish(db, bob, saved.id)).toBe(true);
			expect(await listWishlist(db, bob)).toEqual([]);
			await deleteUser(db, alice);
			const [{ n }] = await ctx.sql<{ n: number }[]>`SELECT count(*)::int AS n FROM wishlist_items`;
			expect(n).toBe(0);
		});
	});
});
