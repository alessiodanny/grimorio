/**
 * Copies owned of the cards on a page of results (spec fase 4 §7.1): only for the signed-in user, only
 * the cards of that page. Never anyone else's collection.
 */
import { ownedCounts } from '../collection/repo.ts';
import type { Db } from '../db/client.ts';

export async function ownedOnPage(
	db: Db,
	user: App.Locals['user'],
	results: ReadonlyArray<{ oracleId: string }>
): Promise<Record<string, number> | null> {
	if (!user) return null;
	const counts = await ownedCounts(db, user.id, [...new Set(results.map((r) => r.oracleId))]);
	return Object.fromEntries(counts);
}
