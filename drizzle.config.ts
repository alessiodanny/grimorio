import { defineConfig } from 'drizzle-kit';

export default defineConfig({
	// Only `tables.ts`: price_snapshots (partitioned) is created by a hand-written migration
	// and lives in `price-snapshots.ts`, which drizzle-kit must never see.
	schema: './src/lib/server/db/tables.ts',
	out: './src/lib/server/db/migrations',
	dialect: 'postgresql',
	// `generate` does not need a database; `migrate`/`push`/`studio` do.
	dbCredentials: { url: process.env.DATABASE_URL ?? '' },
	verbose: true,
	strict: true
});
