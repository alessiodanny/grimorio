/**
 * The daily push (spec fase 10 §7.2): at most one a day per person, to every device of theirs, with
 * a summary of the unread alerts not pushed yet; tapping it opens the alert centre.
 * Devices the push service calls expired (404/410) are removed; other errors keep them.
 */
import type postgres from 'postgres';
import webpush from 'web-push';
import { pushText } from '#lib/alerts/push-text.ts';

export type PushSender = (
	subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
	payload: string
) => Promise<{ statusCode: number }>;

const DAY_SECONDS = 24 * 60 * 60;

/** The sender of the running site, with its VAPID keys. */
export function webPushSender(vapid: {
	publicKey: string;
	privateKey: string;
	subject: string;
}): PushSender {
	return async (subscription, payload) => {
		try {
			const result = await webpush.sendNotification(subscription, payload, {
				vapidDetails: vapid,
				TTL: DAY_SECONDS,
				// a slow push service never holds up the others
				timeout: 10_000
			});
			return { statusCode: result.statusCode };
		} catch (err) {
			const status = (err as { statusCode?: number }).statusCode;
			if (typeof status === 'number') return { statusCode: status };
			throw err;
		}
	};
}

interface Due {
	id: string;
	wishlist: number;
	searches: number;
	/** The last alert this push covers. */
	upTo: number;
}

interface Device {
	id: number;
	endpoint: string;
	p256dh: string;
	auth: string;
	locale: string;
}

/** `send = null`: no VAPID keys, push off (the alert centre works the same). */
export async function sendDailyPushes(
	sql: postgres.Sql,
	today: string,
	send: PushSender | null
): Promise<{ users: number; sent: number; removed: number }> {
	if (!send) return { users: 0, sent: 0, removed: 0 };
	// unread alerts not pushed yet; never twice the same day
	const due = await sql<Due[]>`
		SELECT u.id,
			count(*) FILTER (WHERE n.kind = 'wishlist')::int AS wishlist,
			count(*) FILTER (WHERE n.kind = 'search')::int AS searches,
			max(n.id)::float8 AS "upTo"
		FROM users u
		JOIN notifications n ON n.user_id = u.id AND n.read_at IS NULL AND n.pushed_at IS NULL
		WHERE u.last_push_on IS DISTINCT FROM ${today}::date
			AND EXISTS (SELECT 1 FROM push_subscriptions s WHERE s.user_id = u.id)
		GROUP BY u.id`;

	let sent = 0;
	let removed = 0;
	for (const user of due) {
		const devices = await sql<Device[]>`
			SELECT id, endpoint, p256dh, auth, locale FROM push_subscriptions WHERE user_id = ${user.id}`;
		let delivered = false;
		for (const device of devices) {
			const text = pushText(device.locale, user);
			const payload = JSON.stringify({
				...text,
				url: `/${device.locale === 'it' ? 'it' : 'en'}/notifications`
			});
			let status: number;
			try {
				status = (
					await send(
						{ endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
						payload
					)
				).statusCode;
			} catch (err) {
				console.error(
					`Push to device ${device.id} failed: ${err instanceof Error ? err.message : err}`
				);
				continue;
			}
			if (status === 404 || status === 410) {
				await sql`DELETE FROM push_subscriptions WHERE id = ${device.id}`;
				removed++;
			} else if (status >= 200 && status < 300) {
				delivered = true;
				sent++;
			}
		}
		if (delivered)
			await sql.begin(async (tx) => {
				await tx`UPDATE users SET last_push_on = ${today}::date WHERE id = ${user.id}`;
				await tx`
					UPDATE notifications SET pushed_at = now()
					WHERE user_id = ${user.id} AND pushed_at IS NULL AND id <= ${user.upTo}`;
			});
	}
	return { users: due.length, sent, removed };
}
