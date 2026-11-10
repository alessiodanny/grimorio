/**
 * Nightly alerts step entry point (fase 10 §7.4), run by cron in the `worker` container right after
 * the prices, whatever their outcome:
 *
 *   node worker/alerts.ts        (pnpm run alerts)
 *
 * Env: DATABASE_URL (required); VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (optional: without
 * them no push is sent, the alert centre fills the same). Exit code 1 if a step failed.
 * Runs outside SvelteKit, so it reads process.env.
 */
import { webPushSender } from '../src/lib/server/alerts/push.ts';
import { runAlerts } from '../src/lib/server/alerts/run-alerts.ts';
import { createDb } from '../src/lib/server/db/client.ts';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
	console.error('DATABASE_URL is not set.');
	process.exit(1);
}
const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
const send =
	VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY && VAPID_SUBJECT
		? webPushSender({
				publicKey: VAPID_PUBLIC_KEY,
				privateKey: VAPID_PRIVATE_KEY,
				subject: VAPID_SUBJECT
			})
		: null;

const { db, sql } = createDb(databaseUrl);

let exitCode = 1;
try {
	const result = await runAlerts({ db, sql, today: new Date().toISOString().slice(0, 10), send });
	console.log(JSON.stringify(result));
	if (result.errors.length === 0) exitCode = 0;
} catch (err) {
	console.error(err);
} finally {
	await sql.end();
}
process.exit(exitCode);
