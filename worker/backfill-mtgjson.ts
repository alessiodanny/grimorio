/**
 * One-off backfill of the Cardmarket history from MTGJSON (spec fase 10 §3), run by hand in the
 * `worker` container (docs/deploy.md, "Storico prezzi da MTGJSON"):
 *
 *   node worker/backfill-mtgjson.ts --prices <AllPrices.json.gz> --identifiers <AllIdentifiers.json.gz> [--check]
 *
 * Env: DATABASE_URL (required). Exit code 0 on success, 2 when the check stops it (nothing written),
 * 1 otherwise. Runs outside SvelteKit, so it reads process.env.
 */
import { parseArgs } from 'node:util';
import { createDb } from '../src/lib/server/db/client.ts';
import { BackfillCheckError, runBackfill } from '../src/lib/server/prices/backfill.ts';

const { values } = parseArgs({
	options: {
		prices: { type: 'string' },
		identifiers: { type: 'string' },
		check: { type: 'boolean', default: false }
	}
});
if (!values.prices || !values.identifiers) {
	console.error('Usage: backfill-mtgjson.ts --prices <file> --identifiers <file> [--check]');
	process.exit(1);
}
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
	console.error('DATABASE_URL is not set.');
	process.exit(1);
}

const { sql } = createDb(databaseUrl);

let exitCode = 1;
try {
	const result = await runBackfill({
		sql,
		pricesPath: values.prices,
		identifiersPath: values.identifiers,
		checkOnly: values.check,
		log: (message) => console.log(message)
	});
	console.log(JSON.stringify(result));
	exitCode = 0;
} catch (err) {
	if (err instanceof BackfillCheckError) {
		console.error(err.message);
		exitCode = 2;
	} else console.error(err);
} finally {
	await sql.end();
}
process.exit(exitCode);
