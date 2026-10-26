import type postgres from 'postgres';

/** `price_snapshots_y2026m10` for 2026-10; `month` is 1-12. */
const partitionName = (year: number, month: number) =>
	`price_snapshots_y${year}m${String(month).padStart(2, '0')}`;

const firstOfMonth = (year: number, month: number) =>
	`${year}-${String(month).padStart(2, '0')}-01`;

/**
 * Creates the `price_snapshots` partitions for the month of `today` (YYYY-MM-DD, UTC)
 * and for the next one. The table has no default partition, so an insert for a month
 * without a partition would fail: the import calls this before every swap.
 */
export async function ensureMonthPartitions(sql: postgres.Sql, today: string): Promise<void> {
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
		const name = partitionName(from.year, from.month);
		// Checked first: CREATE IF NOT EXISTS would emit a notice when the partition exists.
		const [existing] =
			await sql`SELECT 1 FROM pg_tables WHERE schemaname = current_schema() AND tablename = ${name}`;
		if (existing) continue;
		await sql.unsafe(
			`CREATE TABLE ${name}
			 PARTITION OF price_snapshots
			 FOR VALUES FROM ('${firstOfMonth(from.year, from.month)}') TO ('${firstOfMonth(to.year, to.month)}')`
		);
	}
}
