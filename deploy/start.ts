/**
 * Production entry point of the `app` service:
 *   1. applies the pending Drizzle migrations (a failure exits 1: the container restarts and retries);
 *   2. starts the SvelteKit adapter-node server (build/index.js listens on PORT, default 3000).
 *
 * Runs with plain `node deploy/start.ts` (native type stripping). Env: DATABASE_URL.
 */
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
	console.error('DATABASE_URL is not set.');
	process.exit(1);
}

const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} });
try {
	await migrate(drizzle(sql), {
		migrationsFolder: new URL('../src/lib/server/db/migrations', import.meta.url).pathname
	});
	console.log('[start] migrations applied');
} catch (err) {
	console.error('[start] migration failed:', err);
	process.exit(1);
} finally {
	await sql.end();
}

await import('../build/index.js');
