import { describe, expect, it } from 'vitest';
import { sendDailyPushes, type PushSender } from '../../src/lib/server/alerts/push.ts';
import { withTestDb, type TestDbContext } from './setup';

const TODAY = '2026-11-06';

async function user(ctx: TestDbContext, name: string) {
	const [{ id }] = await ctx.sql<
		{ id: string }[]
	>`INSERT INTO users (display_name) VALUES (${name}) RETURNING id`;
	return id;
}

async function alert(
	ctx: TestDbContext,
	userId: string,
	kind: 'wishlist' | 'search',
	at = `${TODAY}T06:40:00Z`
) {
	await ctx.sql`
		INSERT INTO notifications (user_id, kind, payload, created_at)
		VALUES (${userId}, ${kind}, ${JSON.stringify({ kind })}::jsonb, ${at}::timestamptz)`;
}

async function device(ctx: TestDbContext, userId: string, endpoint: string, locale = 'it') {
	await ctx.sql`
		INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, locale)
		VALUES (${userId}, ${endpoint}, 'p', 'a', ${locale})`;
}

function fakeSender(status: Record<string, number> = {}) {
	const sent: Array<{ endpoint: string; payload: { title: string; body: string; url: string } }> =
		[];
	const send: PushSender = async (subscription, payload) => {
		sent.push({ endpoint: subscription.endpoint, payload: JSON.parse(payload) });
		return { statusCode: status[subscription.endpoint] ?? 201 };
	};
	return { send, sent };
}

const endpoints = (ctx: TestDbContext) =>
	ctx.sql<{ endpoint: string }[]>`SELECT endpoint FROM push_subscriptions ORDER BY endpoint`;

describe('sendDailyPushes (fase 10 §7.2)', () => {
	it('one push a day per person, with the summary, to every device', async () => {
		await withTestDb(async (ctx) => {
			const alice = await user(ctx, 'alice');
			await alert(ctx, alice, 'wishlist');
			await alert(ctx, alice, 'wishlist');
			await alert(ctx, alice, 'search');
			await device(ctx, alice, 'https://push.example/a1');
			await device(ctx, alice, 'https://push.example/a2');
			const { send, sent } = fakeSender();
			expect(await sendDailyPushes(ctx.sql, TODAY, send)).toEqual({
				users: 1,
				sent: 2,
				removed: 0
			});
			expect(sent[0].payload).toEqual({
				title: 'Tapped',
				body: '2 carte sotto la tua soglia, 1 ricerca con carte nuove',
				url: '/it/notifications'
			});
			// the same day again: nothing
			expect(await sendDailyPushes(ctx.sql, TODAY, send)).toMatchObject({ sent: 0 });
			// the next day, no new alerts: nothing
			expect(await sendDailyPushes(ctx.sql, '2026-11-07', send)).toMatchObject({ sent: 0 });
			// the next day with a new alert: one more
			await alert(ctx, alice, 'search', '2026-11-08T06:40:00Z');
			expect(await sendDailyPushes(ctx.sql, '2026-11-08', send)).toMatchObject({ sent: 2 });
			expect(sent.at(-1)!.payload.body).toBe('1 ricerca con carte nuove');
		});
	});

	it('an alert made later on a day that already had its push goes out the next day', async () => {
		await withTestDb(async (ctx) => {
			const alice = await user(ctx, 'alice');
			await alert(ctx, alice, 'wishlist', `${TODAY}T06:40:00Z`);
			await device(ctx, alice, 'https://push.example/a1');
			const { send, sent } = fakeSender();
			await sendDailyPushes(ctx.sql, TODAY, send);
			// the step run again by hand at 10:00: the search alerts come now
			await alert(ctx, alice, 'search', `${TODAY}T10:00:00Z`);
			expect(await sendDailyPushes(ctx.sql, TODAY, send)).toMatchObject({ sent: 0 });
			expect(await sendDailyPushes(ctx.sql, '2026-11-07', send)).toMatchObject({ sent: 1 });
			expect(sent.at(-1)!.payload.body).toBe('1 ricerca con carte nuove');
		});
	});

	it('an expired device (404/410) is removed; another error keeps it; others still receive', async () => {
		await withTestDb(async (ctx) => {
			const alice = await user(ctx, 'alice');
			const bob = await user(ctx, 'bob');
			await alert(ctx, alice, 'wishlist');
			await alert(ctx, bob, 'wishlist');
			await device(ctx, alice, 'https://push.example/gone');
			await device(ctx, alice, 'https://push.example/flaky');
			await device(ctx, bob, 'https://push.example/bob', 'en');
			const { send, sent } = fakeSender({
				'https://push.example/gone': 410,
				'https://push.example/flaky': 500
			});
			expect(await sendDailyPushes(ctx.sql, TODAY, send)).toMatchObject({ removed: 1 });
			expect(await endpoints(ctx)).toEqual([
				{ endpoint: 'https://push.example/bob' },
				{ endpoint: 'https://push.example/flaky' }
			]);
			expect(sent.find((s) => s.endpoint.endsWith('bob'))!.payload.body).toBe(
				'1 card below your threshold'
			);
		});
	});

	it('read alerts make no push; without keys nothing is sent', async () => {
		await withTestDb(async (ctx) => {
			const alice = await user(ctx, 'alice');
			await alert(ctx, alice, 'wishlist');
			await device(ctx, alice, 'https://push.example/a1');
			expect(await sendDailyPushes(ctx.sql, TODAY, null)).toEqual({
				users: 0,
				sent: 0,
				removed: 0
			});
			const [{ day }] = await ctx.sql<
				{ day: string | null }[]
			>`SELECT last_push_on::text AS day FROM users`;
			expect(day).toBeNull();
			await ctx.sql`UPDATE notifications SET read_at = now()`;
			const { send, sent } = fakeSender();
			await sendDailyPushes(ctx.sql, TODAY, send);
			expect(sent).toEqual([]);
		});
	});
});
