/**
 * Loads the committed mini fixtures (50 cards, 393 printings, ...) into the database:
 *
 *   pnpm db:migrate && pnpm seed:fixtures
 *
 * Uses DATABASE_URL and today's UTC date; no network access. Re-running with the same
 * fixtures reports "skipped".
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDb } from '../src/lib/server/db/client.ts';
import { runImport } from '../src/lib/server/import/run-import.ts';
import { createFakeSource } from '../tests/fixtures/fake-source.ts';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is not set');

const { db, sql } = createDb(databaseUrl);
const tmpDir = mkdtempSync(join(tmpdir(), 'grimorio-seed-'));
try {
	const result = await runImport({
		db,
		sql,
		source: createFakeSource(),
		tmpDir,
		today: new Date().toISOString().slice(0, 10)
	});
	console.log(JSON.stringify(result));
	if (result.status === 'failed') process.exitCode = 1;
} finally {
	await sql.end();
	rmSync(tmpDir, { recursive: true, force: true });
}
