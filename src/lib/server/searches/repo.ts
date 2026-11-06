/**
 * Saved searches in the database (spec fase 10 §9). Every function takes the user id and filters by
 * owner in the same query: someone else's search is "not found".
 */
import { and, count, desc, eq, sql } from 'drizzle-orm';
import { SEARCH_LIMITS } from '#lib/searches/limits.ts';
import type { Db } from '../db/client.ts';
import { savedSearches, users, type SavedSearchRow } from '../db/schema.ts';

export type { SavedSearchRow };

/**
 * A new saved search, alert off; the cards that show up after `today` will be its new cards.
 * `limit` at `SEARCH_LIMITS.perUser`.
 */
export async function saveSearch(
	db: Db,
	userId: string,
	input: { name: string; query: string },
	today: string
): Promise<{ result: 'ok'; id: number } | { result: 'limit' }> {
	return db.transaction(async (tx) => {
		// one creation at a time per user, so two parallel requests cannot pass the limit together
		await tx.execute(sql`SELECT 1 FROM ${users} WHERE ${users.id} = ${userId} FOR UPDATE`);
		const [{ n }] = await tx
			.select({ n: count() })
			.from(savedSearches)
			.where(eq(savedSearches.userId, userId));
		if (n >= SEARCH_LIMITS.perUser) return { result: 'limit' };
		const [row] = await tx
			.insert(savedSearches)
			.values({ ...input, userId, checkedThrough: today })
			.returning({ id: savedSearches.id });
		return { result: 'ok', id: row.id };
	});
}

/** The user's searches, last saved first. */
export function listSearches(db: Db, userId: string): Promise<SavedSearchRow[]> {
	return db
		.select()
		.from(savedSearches)
		.where(eq(savedSearches.userId, userId))
		.orderBy(desc(savedSearches.createdAt), desc(savedSearches.id));
}

async function change(
	db: Db,
	userId: string,
	id: number,
	set: Partial<typeof savedSearches.$inferInsert>
): Promise<boolean> {
	const rows = await db
		.update(savedSearches)
		.set({ ...set, updatedAt: new Date() })
		.where(and(eq(savedSearches.id, id), eq(savedSearches.userId, userId)))
		.returning({ id: savedSearches.id });
	return rows.length === 1;
}

export const renameSearch = (db: Db, userId: string, id: number, name: string) =>
	change(db, userId, id, { name });

/**
 * The alert on or off. Turned on, it looks only at the cards that show up from now on: the ones
 * that appeared while it was off are not «new» for it.
 */
export const setSearchAlert = (db: Db, userId: string, id: number, alert: boolean, today: string) =>
	change(db, userId, id, alert ? { alert, checkedThrough: today } : { alert });

/** «Ho visto»: the new cards found so far are cleared. */
export const markSearchSeen = (db: Db, userId: string, id: number) =>
	change(db, userId, id, { newCount: 0, newCards: [] });

export async function deleteSearch(db: Db, userId: string, id: number): Promise<boolean> {
	const rows = await db
		.delete(savedSearches)
		.where(and(eq(savedSearches.id, id), eq(savedSearches.userId, userId)))
		.returning({ id: savedSearches.id });
	return rows.length === 1;
}
