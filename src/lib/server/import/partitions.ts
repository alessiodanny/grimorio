import type postgres from 'postgres';

/** Tabelle partizionate per mese su `date`. Il nome finisce in SQL: viene solo da questa lista. */
export type PartitionedTable =
	'price_snapshots' | 'cardmarket_price_history' | 'cardtrader_price_history';

/** `price_snapshots_y2026m10` for 2026-10; `month` is 1-12. */
const partitionName = (table: PartitionedTable, year: number, month: number) =>
	`${table}_y${year}m${String(month).padStart(2, '0')}`;

const firstOfMonth = (year: number, month: number) =>
	`${year}-${String(month).padStart(2, '0')}-01`;

/**
 * Creates the partitions of `table` for the month of `today` (YYYY-MM-DD, UTC) and for the next
 * one. The tables have no default partition, so an insert for a month without a partition would
 * fail: the import and the price job call this before writing.
 */
export async function ensureMonthPartitions(
	sql: postgres.Sql,
	today: string,
	table: PartitionedTable = 'price_snapshots'
): Promise<void> {
	const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(today);
	if (!match) throw new Error(`Invalid date "${today}", expected YYYY-MM-DD`);
	const year = Number(match[1]);
	const month = Number(match[2]);
	const next = month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
	const after =
		next.month === 12
			? { year: next.year + 1, month: 1 }
			: { year: next.year, month: next.month + 1 };

	for (const [from, to] of [
		[{ year, month }, next],
		[next, after]
	] as const) {
		const name = partitionName(table, from.year, from.month);
		// Checked first: CREATE IF NOT EXISTS would emit a notice when the partition exists.
		const [existing] =
			await sql`SELECT 1 FROM pg_tables WHERE schemaname = current_schema() AND tablename = ${name}`;
		if (existing) continue;
		await sql.unsafe(
			`CREATE TABLE ${name}
			 PARTITION OF ${table}
			 FOR VALUES FROM ('${firstOfMonth(from.year, from.month)}') TO ('${firstOfMonth(to.year, to.month)}')`
		);
	}
}
