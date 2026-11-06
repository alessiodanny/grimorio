/**
 * The nightly check of the saved searches (spec fase 10 §9, §7.4): the cards that showed up for
 * the first time since each search's last check, among those it finds. Reprints of old cards are
 * not new; run again the same day, nothing is counted twice; after a night without the check, its
 * cards are found the next night. The cards found stay on the search until they are marked as seen.
 */
import type postgres from 'postgres';
import { SEARCH_LIMITS } from '#lib/searches/limits.ts';
import type { Db } from '../db/client.ts';
import type { NewCardRef } from '../db/schema.ts';
import { loadIndex, type SearchIndex } from '../index/build.ts';
import { newCardsFor } from './new-cards.ts';

interface Row {
	id: number;
	query: string;
	checkedThrough: string;
	newCards: NewCardRef[];
}

export async function checkSavedSearches(
	db: Db,
	sql: postgres.Sql,
	today: string,
	opts: { now?: Date; load?: (db: Db, opts: { oracleIds: string[] }) => Promise<SearchIndex> } = {}
): Promise<{ newOracles: number; searches: number; found: number }> {
	const rows = await sql<Row[]>`
		SELECT id, query, checked_through::text AS "checkedThrough", new_cards AS "newCards"
		FROM saved_searches WHERE alert AND checked_through < ${today}`;
	if (rows.length === 0) return { newOracles: 0, searches: 0, found: 0 };

	const since = rows.reduce((min, r) => (r.checkedThrough < min ? r.checkedThrough : min), today);
	const fresh = await sql<{ oracleId: string; firstSeen: string }[]>`
		SELECT oracle_id AS "oracleId", first_seen::text AS "firstSeen" FROM oracle_first_seen
		WHERE first_seen > ${since} AND first_seen <= ${today}`;

	let found = 0;
	const updates: Array<{ id: number; count: number; cards: NewCardRef[] }> = [];
	if (fresh.length > 0) {
		// one small index of the new cards for every search
		const index = await (opts.load ?? loadIndex)(db, { oracleIds: fresh.map((f) => f.oracleId) });
		for (const row of rows) {
			const mine = new Set(
				fresh.filter((f) => f.firstSeen > row.checkedThrough).map((f) => f.oracleId)
			);
			if (mine.size === 0) continue;
			const result = newCardsFor(index, row.query, mine);
			if (!result || result.count === 0) continue;
			const known = new Set(row.newCards.map((c) => c.oracleId));
			const cards = [...row.newCards, ...result.cards.filter((c) => !known.has(c.oracleId))].slice(
				0,
				SEARCH_LIMITS.newCards
			);
			updates.push({ id: row.id, count: result.count, cards });
			found += result.count;
		}
	}

	const now = (opts.now ?? new Date()).toISOString();
	await sql.begin(async (tx) => {
		for (const u of updates)
			await tx`
				UPDATE saved_searches SET new_count = new_count + ${u.count},
					new_cards = ${JSON.stringify(u.cards)}::jsonb, new_at = ${now}::timestamptz
				WHERE id = ${u.id}`;
		await tx`
			UPDATE saved_searches SET checked_through = ${today}
			WHERE id = ANY(${tx.array(rows.map((r) => r.id))}::int[])`;
	});
	return { newOracles: fresh.length, searches: rows.length, found };
}
