/**
 * Daily import entry point (run by cron in the `worker` container):
 *
 *   node worker/import.ts
 *
 * Env: DATABASE_URL, SCRYFALL_CONTACT (required), HEALTHCHECK_URL (optional), TMPDIR (optional).
 * Exit code 0 on succeeded/skipped, 1 otherwise. Runs outside SvelteKit, so it reads process.env.
 */
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createDb } from '../src/lib/server/db/client.ts';
import { runImport } from '../src/lib/server/import/run-import.ts';
import { createScryfallSource } from '../src/lib/server/scryfall/client.ts';

const contact = process.env.SCRYFALL_CONTACT;
if (!contact) {
	console.error('SCRYFALL_CONTACT is not set: Scryfall requires a contact in the User-Agent.');
	process.exit(1);
}
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
	console.error('DATABASE_URL is not set.');
	process.exit(1);
}

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const { db, sql } = createDb(databaseUrl);

let exitCode = 1;
try {
	const result = await runImport({
		db,
		sql,
		source: createScryfallSource({ contact, version }),
		tmpDir: tmpdir(),
		today: new Date().toISOString().slice(0, 10),
		healthcheckUrl: process.env.HEALTHCHECK_URL || undefined
	});
	console.log(JSON.stringify(result));
	if (result.status !== 'failed') exitCode = 0;
} catch (err) {
	console.error(err);
} finally {
	await sql.end();
}
process.exit(exitCode);
