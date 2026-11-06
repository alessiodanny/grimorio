/**
 * The wishlist in the database (spec fase 10 §8). Every function takes the user id and filters by
 * owner in the same query: someone else's row is "not found".
 */
import { and, count, desc, eq, sql } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { users, wishlistItems, type WishlistRow } from '../db/schema.ts';
import { WISHLIST_LIMITS } from './limits.ts';

export type { WishlistRow };

/**
 * The alert stays fired when the thresholds stay the same, and is armed again when one changes:
 * saving the same thresholds never makes it fire twice.
 */
const stillTriggered = (belowCents: number | null, dropPercent: number | null) =>
	sql<boolean>`${wishlistItems.triggered}
		AND ${wishlistItems.belowCents} IS NOT DISTINCT FROM ${belowCents}::int
		AND ${wishlistItems.dropPercent} IS NOT DISTINCT FROM ${dropPercent}::smallint`;

export interface WishInput {
	oracleId: string;
	/** null: any printing. */
	printingId: string | null;
	foil: boolean;
	cardName: string;
	belowCents: number | null;
	dropPercent: number | null;
	/** CardTrader price now, in cents; null without one (the first price after fills it). */
	baseCents: number | null;
}

/**
 * Adds a card, or changes the row with the same card, printing and finish: new thresholds, armed
 * again; the base price stays the one of when the card was added, unless it was missing.
 */
export async function saveWish(
	db: Db,
	userId: string,
	input: WishInput
): Promise<{ result: 'ok'; id: number } | { result: 'limit' }> {
	return db.transaction(async (tx) => {
		// one change at a time per user, so two parallel requests cannot pass the limit together
		await tx.execute(sql`SELECT 1 FROM ${users} WHERE ${users.id} = ${userId} FOR UPDATE`);
		const printing =
			input.printingId === null
				? sql`${wishlistItems.printingId} IS NULL`
				: eq(wishlistItems.printingId, input.printingId);
		const [existing] = await tx
			.select({ id: wishlistItems.id })
			.from(wishlistItems)
			.where(
				and(
					eq(wishlistItems.userId, userId),
					eq(wishlistItems.oracleId, input.oracleId),
					eq(wishlistItems.foil, input.foil),
					printing
				)
			);
		if (existing) {
			await tx
				.update(wishlistItems)
				.set({
					belowCents: input.belowCents,
					dropPercent: input.dropPercent,
					baseCents: sql`coalesce(${wishlistItems.baseCents}, ${input.baseCents})`,
					triggered: stillTriggered(input.belowCents, input.dropPercent),
					updatedAt: new Date()
				})
				.where(eq(wishlistItems.id, existing.id));
			return { result: 'ok', id: existing.id };
		}
		const [{ n }] = await tx
			.select({ n: count() })
			.from(wishlistItems)
			.where(eq(wishlistItems.userId, userId));
		if (n >= WISHLIST_LIMITS.items) return { result: 'limit' };
		const [row] = await tx
			.insert(wishlistItems)
			.values({ ...input, userId })
			.returning({ id: wishlistItems.id });
		return { result: 'ok', id: row.id };
	});
}

export async function removeWish(db: Db, userId: string, id: number): Promise<boolean> {
	const rows = await db
		.delete(wishlistItems)
		.where(and(eq(wishlistItems.id, id), eq(wishlistItems.userId, userId)))
		.returning({ id: wishlistItems.id });
	return rows.length === 1;
}

/** The user's list, last added first. */
export function listWishlist(db: Db, userId: string): Promise<WishlistRow[]> {
	return db
		.select()
		.from(wishlistItems)
		.where(eq(wishlistItems.userId, userId))
		.orderBy(desc(wishlistItems.addedAt), desc(wishlistItems.id));
}

/** The user's rows of one card (the card page says it is already in the list). */
export function wishesOfOracle(db: Db, userId: string, oracleId: string): Promise<WishlistRow[]> {
	return db
		.select()
		.from(wishlistItems)
		.where(and(eq(wishlistItems.userId, userId), eq(wishlistItems.oracleId, oracleId)))
		.orderBy(wishlistItems.id);
}

/** New thresholds for one of the user's rows (the wishlist page); armed again. */
export async function updateThresholds(
	db: Db,
	userId: string,
	id: number,
	thresholds: { belowCents: number | null; dropPercent: number | null }
): Promise<boolean> {
	const rows = await db
		.update(wishlistItems)
		.set({
			...thresholds,
			triggered: stillTriggered(thresholds.belowCents, thresholds.dropPercent),
			updatedAt: new Date()
		})
		.where(and(eq(wishlistItems.id, id), eq(wishlistItems.userId, userId)))
		.returning({ id: wishlistItems.id });
	return rows.length === 1;
}
