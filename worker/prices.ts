/**
 * Nightly price job entry point (run by cron in the `worker` container, after the import):
 *
 *   node worker/prices.ts        (pnpm run prices)
 *
 * Env: DATABASE_URL (required), CARDTRADER_TOKEN (optional: without it CardTrader is skipped),
 * PRICES_HEALTHCHECK_URL (optional). Exit code 1 if a source failed, 0 otherwise.
 * Runs outside SvelteKit, so it reads process.env.
 */
import { createDb } from '../src/lib/server/db/client.ts';
import { fetchPriceGuide } from '../src/lib/server/prices/cardmarket.ts';
import { createCardTraderClient } from '../src/lib/server/prices/cardtrader-client.ts';
import { runPrices } from '../src/lib/server/prices/run-prices.ts';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
	console.error('DATABASE_URL is not set.');
	process.exit(1);
}
const token = process.env.CARDTRADER_TOKEN;

const { db, sql } = createDb(databaseUrl);

let exitCode = 1;
try {
	const result = await runPrices({
		db,
		sql,
		sources: {
			cardmarket: () => fetchPriceGuide(),
			cardtrader: token ? createCardTraderClient({ token }) : undefined
		},
		today: new Date().toISOString().slice(0, 10),
		healthcheckUrl: process.env.PRICES_HEALTHCHECK_URL || undefined,
		log: (message) => console.log(message)
	});
	console.log(JSON.stringify(result));
	if (result.cardmarket.status !== 'failed' && result.cardtrader.status !== 'failed') exitCode = 0;
} catch (err) {
	console.error(err);
} finally {
	await sql.end();
}
process.exit(exitCode);
