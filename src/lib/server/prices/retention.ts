/**
 * History retention (spec fase 2 §5.3): every change for 12 months, then one row per week.
 * Change logs keep the last row of each key and ISO week; the full Scryfall snapshots keep Mondays.
 * Rows of the last 12 months are never read or touched.
 */
import type postgres from 'postgres';
import type { PartitionedTable } from '../import/partitions.ts';

/** Change-log tables and their key columns. */
const CHANGE_LOGS = [
	['cardmarket_price_history', ['id_product']],
	['cardtrader_price_history', ['printing_id', 'foil']]
] as const;

export async function compactHistory(
	sql: postgres.Sql,
	today: string
): Promise<{ deleted: Record<PartitionedTable, number> }> {
	const cutoff = `($1::date - interval '12 months')::date`;
	const deleted = {} as Record<PartitionedTable, number>;

	const snapshots = await sql.unsafe(
		`DELETE FROM price_snapshots WHERE date < ${cutoff} AND extract(isodow FROM date) <> 1`,
		[today]
	);
	deleted.price_snapshots = snapshots.count;

	for (const [table, key] of CHANGE_LOGS) {
		const keys = key.join(', ');
		const sameRow = [...key, 'date'].map((col) => `h.${col} = old.${col}`).join(' AND ');
		const result = await sql.unsafe(
			`DELETE FROM ${table} h
			 USING (
				SELECT ${keys}, date, row_number() OVER (
					PARTITION BY ${keys}, date_trunc('week', date) ORDER BY date DESC
				) AS rank
				FROM ${table} WHERE date < ${cutoff}
			 ) old
			 WHERE old.rank > 1 AND ${sameRow}`,
			[today]
		);
		deleted[table] = result.count;
	}
	return { deleted };
}
