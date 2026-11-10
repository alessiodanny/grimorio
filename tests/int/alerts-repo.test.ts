import { describe, expect, it } from 'vitest';
import { deleteUser } from '../../src/lib/server/auth/users.ts';
import type { Db } from '../../src/lib/server/db/client.ts';
import {
	alertSettings,
	deletePushSubscription,
	listNotifications,
	markAllRead,
	purgeNotifications,
	savePushSubscription,
	setAlertSettings,
	unreadCount
} from '../../src/lib/server/alerts/repo.ts';
import { withTestDb, type TestDbContext } from './setup';

async function user(ctx: TestDbContext, name: string) {
	const [{ id }] = await ctx.sql<
		{ id: string }[]
	>`INSERT INTO users (display_name) VALUES (${name}) RETURNING id`;
	return id;
}

const payload = (name: string) =>
	JSON.stringify({
		kind: 'wishlist',
		wishId: 1,
		name,
		priceCents: 180,
		anyPrinting: true,
		set: null,
		cn: null
	});

async function notify(ctx: TestDbContext, userId: string, name: string, createdAt = 'now()') {
	await ctx.sql.unsafe(
		`INSERT INTO notifications (user_id, kind, payload, created_at) VALUES ($1, 'wishlist', $2::jsonb, ${createdAt})`,
		[userId, payload(name)]
	);
}

const sub = (endpoint: string) => ({ endpoint, p256dh: 'p', auth: 'a', locale: 'it' });

describe('alerts repository (fase 10 §7)', () => {
	it("lists and counts one's own notifications, newest first, and marks them read", async () => {
		await withTestDb(async (ctx) => {
			const db = ctx.db as Db;
			const alice = await user(ctx, 'alice');
			const bob = await user(ctx, 'bob');
			await notify(ctx, alice, 'Old', "now() - interval '1 day'");
			await notify(ctx, alice, 'New');
			await notify(ctx, bob, 'Bob');
			expect(await unreadCount(db, alice)).toBe(2);
			const list = await listNotifications(db, alice);
			expect(list.map((n) => (n.payload as { name: string }).name)).toEqual(['New', 'Old']);
			await markAllRead(db, alice);
			expect(await unreadCount(db, alice)).toBe(0);
			expect(await unreadCount(db, bob)).toBe(1);
		});
	});

	it('keeps notifications 90 days', async () => {
		await withTestDb(async (ctx) => {
			const alice = await user(ctx, 'alice');
			await notify(ctx, alice, 'Gone', "now() - interval '91 days'");
			await notify(ctx, alice, 'Kept', "now() - interval '89 days'");
			await purgeNotifications(ctx.sql, new Date());
			const rest = await listNotifications(ctx.db as Db, alice);
			expect(rest.map((n) => (n.payload as { name: string }).name)).toEqual(['Kept']);
		});
	});

	it("one row per push endpoint; deleting only one's own", async () => {
		await withTestDb(async (ctx) => {
			const db = ctx.db as Db;
			const alice = await user(ctx, 'alice');
			const bob = await user(ctx, 'bob');
			await savePushSubscription(db, alice, sub('https://push.example/1'));
			await savePushSubscription(db, alice, sub('https://push.example/1'));
			const rows = () => ctx.sql<{ user_id: string }[]>`SELECT user_id FROM push_subscriptions`;
			expect(await rows()).toEqual([{ user_id: alice }]);
			// the same device now signed in as bob
			await savePushSubscription(db, bob, sub('https://push.example/1'));
			expect(await rows()).toEqual([{ user_id: bob }]);
			expect(await deletePushSubscription(db, alice, 'https://push.example/1')).toBe(false);
			expect(await deletePushSubscription(db, bob, 'https://push.example/1')).toBe(true);
			expect(await rows()).toEqual([]);
		});
	});

	it('alert settings default to on and can be changed', async () => {
		await withTestDb(async (ctx) => {
			const db = ctx.db as Db;
			const alice = await user(ctx, 'alice');
			expect(await alertSettings(db, alice)).toEqual({ wishlist: true, searches: true });
			await setAlertSettings(db, alice, { wishlist: false });
			expect(await alertSettings(db, alice)).toEqual({ wishlist: false, searches: true });
		});
	});

	it('everything goes with the account', async () => {
		await withTestDb(async (ctx) => {
			const db = ctx.db as Db;
			const alice = await user(ctx, 'alice');
			await notify(ctx, alice, 'X');
			await savePushSubscription(db, alice, sub('https://push.example/2'));
			await deleteUser(db, alice);
			const [{ n }] = await ctx.sql<{ n: number }[]>`
				SELECT (SELECT count(*) FROM notifications) + (SELECT count(*) FROM push_subscriptions) AS n`;
			expect(Number(n)).toBe(0);
		});
	});
});
