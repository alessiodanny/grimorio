/**
 * The nightly alerts step (spec fase 10 §7.4), after the prices: the wishlist thresholds (F), the new
 * cards of the saved searches (G), the alerts they make, the daily push, the 90-day cleanup. Each
 * step logs its failure and the next one runs; run again, nothing is made or sent twice.
 */
import type postgres from 'postgres';
import type { Db } from '../db/client.ts';
import { checkSavedSearches } from '../searches/check.ts';
import { checkWishlist } from '../wishlist/check.ts';
import { collectNotifications } from './collect.ts';
import { sendDailyPushes, type PushSender } from './push.ts';
import { purgeNotifications } from './repo.ts';

export interface AlertsDeps {
	db: Db;
	sql: postgres.Sql;
	today: string;
	now?: Date;
	/** null: no VAPID keys, push off. */
	send: PushSender | null;
	/** The checks of F and G (injectable in the tests). */
	steps?: {
		wishlist?: (sql: postgres.Sql, today: string) => Promise<unknown>;
		searches?: (db: Db, sql: postgres.Sql) => Promise<unknown>;
	};
}

export async function runAlerts(deps: AlertsDeps) {
	const { db, sql, today, send } = deps;
	const now = deps.now ?? new Date();
	const errors: string[] = [];
	const step = async <T>(name: string, work: () => Promise<T>): Promise<T | null> => {
		try {
			return await work();
		} catch (err) {
			errors.push(name);
			console.error(`Alerts step ${name} failed: ${err instanceof Error ? err.message : err}`);
			return null;
		}
	};
	const wishlist = await step('wishlist', () =>
		(deps.steps?.wishlist ?? checkWishlist)(sql, today)
	);
	const searches = await step('searches', () =>
		(deps.steps?.searches ?? checkSavedSearches)(db, sql)
	);
	const notifications = await step('notifications', () => collectNotifications(sql, now));
	const push = await step('push', () => sendDailyPushes(sql, today, send));
	const purged = await step('purge', () => purgeNotifications(sql, now));
	return { wishlist, searches, notifications, push, purged, errors };
}
