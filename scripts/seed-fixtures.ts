/**
 * Loads the committed mini fixtures (50 cards, 393 printings, ...) into the database, then made-up
 * Cardmarket and CardTrader prices for them (tests/fixtures/fake-prices.ts):
 *
 *   pnpm db:migrate && pnpm seed:fixtures
 *
 * Uses DATABASE_URL and today's UTC date; no network access. Re-running with the same
 * fixtures reports "skipped" and leaves the prices alone.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDb } from '../src/lib/server/db/client.ts';
import { runImport } from '../src/lib/server/import/run-import.ts';
import { runPrices } from '../src/lib/server/prices/run-prices.ts';
import { createFakeCardmarket, createFakeCardTrader } from '../tests/fixtures/fake-prices.ts';
import { createFakeSource } from '../tests/fixtures/fake-source.ts';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is not set');

const { db, sql } = createDb(databaseUrl);
const tmpDir = mkdtempSync(join(tmpdir(), 'tapped-seed-'));
try {
	const today = new Date().toISOString().slice(0, 10);
	const result = await runImport({ db, sql, source: createFakeSource(), tmpDir, today });
	console.log(JSON.stringify(result));
	if (result.status === 'failed') process.exitCode = 1;
	// only right after a fresh import: never mix made-up prices into real data
	if (result.status === 'succeeded') {
		const sources = { cardmarket: createFakeCardmarket(), cardtrader: createFakeCardTrader() };
		const prices = await runPrices({ db, sql, sources, today });
		console.log(JSON.stringify(prices));
		if (prices.cardmarket.status === 'failed' || prices.cardtrader.status === 'failed') {
			process.exitCode = 1;
		}
	}
} finally {
	await sql.end();
	rmSync(tmpDir, { recursive: true, force: true });
}
