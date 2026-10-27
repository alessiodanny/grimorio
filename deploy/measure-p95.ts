/**
 * Search latency on the production index and hardware (spec §6.6: p95 < 20 ms per server-side
 * search, cache off). Loads the index from Postgres as the app does, then runs the 50 benchmark
 * queries of tests/bench/measure.ts 20 times each and prints p50/p95/max and the slowest queries.
 * Read-only. On the VPS (docs/deploy.md, "Verifica prestazioni"):
 *
 *   docker compose -f deploy/docker-compose.prod.yml run --rm --no-deps app node deploy/measure-p95.ts
 *
 * Env: DATABASE_URL. Exit code 1 if a query fails or p95 is not under the 20 ms target.
 */
import { registerHooks } from 'node:module';

// The query engine imports its modules without an extension (Vite resolves them in the app
// bundle); plain Node needs the `.ts` added.
registerHooks({
	resolve(specifier, context, nextResolve) {
		if (/^\.\.?\//.test(specifier) && !/\.[cm]?[jt]s$/.test(specifier)) {
			try {
				return nextResolve(specifier, context);
			} catch {
				return nextResolve(`${specifier}.ts`, context);
			}
		}
		return nextResolve(specifier, context);
	}
});

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
	console.error('DATABASE_URL is not set.');
	process.exit(1);
}

const { createDb } = await import('../src/lib/server/db/client.ts');
const { loadIndex } = await import('../src/lib/server/index/build.ts');
const { formatLatency, measureSearch, P95_TARGET_MS } = await import('../tests/bench/measure.ts');

const { db, sql } = createDb(databaseUrl);
try {
	const started = performance.now();
	const index = await loadIndex(db);
	const seconds = ((performance.now() - started) / 1000).toFixed(1);
	console.log(`index: ${index.cards.length} cards loaded in ${seconds} s`);
	const latency = measureSearch(index);
	console.log(formatLatency('production index', latency));
	if (latency.failed.length > 0) console.log(`failed queries: ${latency.failed.join(' | ')}`);
	process.exitCode = latency.failed.length === 0 && latency.p95 < P95_TARGET_MS ? 0 : 1;
} finally {
	await sql.end();
}
