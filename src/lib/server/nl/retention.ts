/**
 * Retention of the natural-language search (spec fase 3 §5): the log keeps 180 days, the cache
 * 7 days (older entries are never served anyway). Runs with the nightly price job.
 */
import type postgres from 'postgres';

export async function purgeNl(
	sql: postgres.Sql,
	now: Date = new Date()
): Promise<{ requests: number; cache: number }> {
	const at = now.toISOString();
	const requests = await sql`
		DELETE FROM nl_requests WHERE created_at < ${at}::timestamptz - interval '180 days'`;
	const cache = await sql`
		DELETE FROM nl_cache WHERE created_at < ${at}::timestamptz - interval '7 days'`;
	return { requests: requests.count, cache: cache.count };
}
