/**
 * The day each card (oracle) shows up for the first time (spec fase 10 §9): the «new cards» of the
 * saved searches. Reprints keep the day of their oracle. The first time, every card already in the
 * database is «already seen» (NULL), so the first night after the release finds nothing new.
 */
import type postgres from 'postgres';

export async function recordFirstSeen(
	sql: postgres.Sql,
	today: string
): Promise<{ added: number; baseline: boolean }> {
	return sql.begin(async (tx) => {
		// one import at a time writes here: the lock keeps the «first time» check honest
		await tx`LOCK TABLE oracle_first_seen IN SHARE ROW EXCLUSIVE MODE`;
		const [{ empty }] = await tx<{ empty: boolean }[]>`
			SELECT NOT EXISTS (SELECT 1 FROM oracle_first_seen) AS empty`;
		const day = empty ? null : today;
		const rows = await tx`
			INSERT INTO oracle_first_seen (oracle_id, first_seen)
			SELECT oracle_id, ${day}::date FROM oracle_cards
			ON CONFLICT (oracle_id) DO NOTHING
			RETURNING oracle_id`;
		return { added: rows.length, baseline: empty };
	});
}
