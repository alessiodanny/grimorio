/**
 * The alert centre and the push devices in the database (spec fase 10 §7). Every function takes the
 * user id and filters by owner in the same query.
 */
import { and, count, desc, eq, isNull, sql } from 'drizzle-orm';
import type postgres from 'postgres';
import type { Db } from '../db/client.ts';
import { notifications, pushSubscriptions, users, type NotificationRow } from '../db/schema.ts';

export type { NotificationRow };

/** How long alerts are kept (§7.1). */
export const KEEP_DAYS = 90;

export function listNotifications(db: Db, userId: string, limit = 100): Promise<NotificationRow[]> {
	return db
		.select()
		.from(notifications)
		.where(eq(notifications.userId, userId))
		.orderBy(desc(notifications.createdAt), desc(notifications.id))
		.limit(limit);
}

export async function unreadCount(db: Db, userId: string): Promise<number> {
	const [{ n }] = await db
		.select({ n: count() })
		.from(notifications)
		.where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
	return n;
}

export async function markAllRead(db: Db, userId: string): Promise<void> {
	await db
		.update(notifications)
		.set({ readAt: new Date() })
		.where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
}

export async function purgeNotifications(sql: postgres.Sql, now: Date): Promise<number> {
	const rows = await sql`
		DELETE FROM notifications
		WHERE created_at < ${now.toISOString()}::timestamptz - make_interval(days => ${KEEP_DAYS})
		RETURNING id`;
	return rows.length;
}

export interface PushSubscriptionInput {
	endpoint: string;
	p256dh: string;
	auth: string;
	locale: string;
}

/** Devices per person: past these, the oldest gives way. */
export const MAX_PUSH_DEVICES = 10;

/** A device turns push on; an endpoint already known goes to whoever saves it now. */
export async function savePushSubscription(
	db: Db,
	userId: string,
	input: PushSubscriptionInput
): Promise<void> {
	await db.transaction(async (tx) => {
		await tx
			.insert(pushSubscriptions)
			.values({ ...input, userId })
			.onConflictDoUpdate({
				target: pushSubscriptions.endpoint,
				set: { userId, p256dh: input.p256dh, auth: input.auth, locale: input.locale }
			});
		await tx.execute(sql`
			DELETE FROM ${pushSubscriptions} WHERE ${pushSubscriptions.userId} = ${userId}
				AND ${pushSubscriptions.id} NOT IN (
					SELECT id FROM ${pushSubscriptions} WHERE ${pushSubscriptions.userId} = ${userId}
					ORDER BY id DESC LIMIT ${MAX_PUSH_DEVICES}
				)`);
	});
}

export async function deletePushSubscription(
	db: Db,
	userId: string,
	endpoint: string
): Promise<boolean> {
	const rows = await db
		.delete(pushSubscriptions)
		.where(and(eq(pushSubscriptions.endpoint, endpoint), eq(pushSubscriptions.userId, userId)))
		.returning({ id: pushSubscriptions.id });
	return rows.length === 1;
}

export async function pushDevices(db: Db, userId: string): Promise<number> {
	const [{ n }] = await db
		.select({ n: count() })
		.from(pushSubscriptions)
		.where(eq(pushSubscriptions.userId, userId));
	return n;
}

export interface AlertSettings {
	wishlist: boolean;
	searches: boolean;
}

export async function alertSettings(db: Db, userId: string): Promise<AlertSettings> {
	const [row] = await db
		.select({ wishlist: users.alertsWishlist, searches: users.alertsSearches })
		.from(users)
		.where(eq(users.id, userId));
	return row ?? { wishlist: true, searches: true };
}

export async function setAlertSettings(
	db: Db,
	userId: string,
	settings: Partial<AlertSettings>
): Promise<void> {
	const set: Partial<typeof users.$inferInsert> = {};
	if (settings.wishlist !== undefined) set.alertsWishlist = settings.wishlist;
	if (settings.searches !== undefined) set.alertsSearches = settings.searches;
	if (Object.keys(set).length) await db.update(users).set(set).where(eq(users.id, userId));
}
