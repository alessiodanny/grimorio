/**
 * Retention of the card scan (spec fase 10 parte H §4): the log keeps 180 days, the per-person
 * counters only the current UTC day. Runs with the nightly price job.
 */
import type postgres from 'postgres';

export async function purgeScans(
	sql: postgres.Sql,
	now: Date = new Date()
): Promise<{ requests: number; usage: number }> {
	const at = now.toISOString();
	const requests = await sql`
		DELETE FROM scan_requests WHERE created_at < ${at}::timestamptz - interval '180 days'`;
	const usage = await sql`DELETE FROM scan_usage WHERE day < ${at.slice(0, 10)}::date`;
	return { requests: requests.count, usage: usage.count };
}
