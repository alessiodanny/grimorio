/**
 * The nightly check of the saved searches (spec fase 10 §9, §7.4): the cards the import recorded for
 * the first time since each search last looked, among those it finds. The search remembers where it
 * stopped with the import's counter (`oracle_first_seen.seq`), never with a date: an import run by
 * hand after the check, or a search saved in the night, loses no card. Reprints of old cards are not
 * new; run again, nothing is counted twice. The cards found stay on the search until they are seen.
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
	checkedSeq: number;
	newCards: NewCardRef[];
}

export async function checkSavedSearches(
	db: Db,
	sql: postgres.Sql,
	opts: {
		now?: Date;
		load?: (db: Db, opts: { oracleIds: string[] }) => Promise<SearchIndex>;
		find?: typeof newCardsFor;
	} = {}
): Promise<{ newOracles: number; searches: number; found: number }> {
	const rows = await sql<Row[]>`
		SELECT id, query, checked_seq::float8 AS "checkedSeq", new_cards AS "newCards"
		FROM saved_searches WHERE alert`;
	if (rows.length === 0) return { newOracles: 0, searches: 0, found: 0 };

	const since = Math.min(...rows.map((r) => r.checkedSeq));
	// everything recorded after the oldest mark; the «already there» rows (NULL day) are never new
	const recorded = await sql<{ oracleId: string; seq: number; isNew: boolean }[]>`
		SELECT oracle_id AS "oracleId", seq::float8 AS seq, first_seen IS NOT NULL AS "isNew"
		FROM oracle_first_seen WHERE seq > ${since}`;
	if (recorded.length === 0) return { newOracles: 0, searches: rows.length, found: 0 };
	const upTo = Math.max(...recorded.map((r) => r.seq));
	const fresh = recorded.filter((r) => r.isNew);

	let found = 0;
	const updates: Array<{ id: number; count: number; cards: NewCardRef[] }> = [];
	if (fresh.length > 0) {
		// one small index of the new cards for every search
		const index = await (opts.load ?? loadIndex)(db, { oracleIds: fresh.map((f) => f.oracleId) });
		const find = opts.find ?? newCardsFor;
		for (const row of rows) {
			const mine = new Set(fresh.filter((f) => f.seq > row.checkedSeq).map((f) => f.oracleId));
			if (mine.size === 0) continue;
			let result: ReturnType<typeof newCardsFor>;
			try {
				result = find(index, row.query, mine);
			} catch (err) {
				// one search never stops the others
				console.error(`Saved search ${row.id} failed: ${err instanceof Error ? err.message : err}`);
				continue;
			}
			if (!result || result.count === 0) continue;
			const known = new Set(row.newCards.map((c) => c.oracleId));
			// the newest stay: an alert lists the cards it announces (fase 10 §7)
			const cards = [...row.newCards, ...result.cards.filter((c) => !known.has(c.oracleId))].slice(
				-SEARCH_LIMITS.newCards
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
		// only forward: a search whose alert was turned on meanwhile keeps its newer mark
		await tx`
			UPDATE saved_searches SET checked_seq = ${upTo}
			WHERE id = ANY(${tx.array(rows.map((r) => r.id))}::int[]) AND checked_seq < ${upTo}`;
	});
	return { newOracles: fresh.length, searches: rows.length, found };
}
