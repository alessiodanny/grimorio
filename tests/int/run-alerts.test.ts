import { describe, expect, it } from 'vitest';
import type { Db } from '../../src/lib/server/db/client.ts';
import { ALERTS_LOCK_KEY, runAlerts } from '../../src/lib/server/alerts/run-alerts.ts';
import type { PushSender } from '../../src/lib/server/alerts/push.ts';
import { withTestDb, type TestDbContext } from './setup';

const TODAY = '2026-11-06';
const NOW = new Date('2026-11-06T06:40:00Z');

async function setup(ctx: TestDbContext) {
	const [{ id: user }] = await ctx.sql<{ id: string }[]>`
		INSERT INTO users (display_name) VALUES ('alice') RETURNING id`;
	// what the checks of F and G leave behind: a fired threshold, a search with new cards
	await ctx.sql`
		INSERT INTO wishlist_items (user_id, oracle_id, foil, card_name, below_cents, price_cents, triggered, triggered_at)
		VALUES (${user}, gen_random_uuid(), false, 'Lightning Bolt', 200, 150, true, ${NOW.toISOString()}::timestamptz)`;
	await ctx.sql`
		INSERT INTO saved_searches (user_id, name, query, alert, new_count, new_cards)
		VALUES (${user}, 'Draghi', 't:dragon', true, 2, '[]'::jsonb)`;
	await ctx.sql`
		INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, locale)
		VALUES (${user}, 'https://push.example/1', 'p', 'a', 'it')`;
	return user;
}

function sender() {
	const sent: string[] = [];
	const send: PushSender = async (_sub, payload) => {
		sent.push(payload);
		return { statusCode: 201 };
	};
	return { send, sent };
}

const count = async (ctx: TestDbContext) =>
	Number((await ctx.sql<{ n: string }[]>`SELECT count(*) AS n FROM notifications`)[0].n);

describe('runAlerts (fase 10 §7.4)', () => {
	it('checks, makes the alerts, sends one push; run again, nothing twice', async () => {
		await withTestDb(async (ctx) => {
			await setup(ctx);
			const { send, sent } = sender();
			const deps = { db: ctx.db as Db, sql: ctx.sql, today: TODAY, now: NOW, send };
			const result = await runAlerts(deps);
			expect(result).toMatchObject({
				notifications: { wishlist: 1, searches: 1 },
				push: { sent: 1 }
			});
			expect(await count(ctx)).toBe(2);
			expect(sent).toHaveLength(1);
			await runAlerts(deps);
			expect(await count(ctx)).toBe(2);
			expect(sent).toHaveLength(1);
		});
	});

	it('a step that fails does not stop the others', async () => {
		await withTestDb(async (ctx) => {
			await setup(ctx);
			const { send, sent } = sender();
			const result = await runAlerts({
				db: ctx.db as Db,
				sql: ctx.sql,
				today: TODAY,
				now: NOW,
				send,
				steps: {
					wishlist: async () => {
						throw new Error('boom');
					},
					searches: async () => {
						throw new Error('boom');
					}
				}
			});
			expect(result.errors).toEqual(['wishlist', 'searches']);
			expect(await count(ctx)).toBe(2);
			expect(sent).toHaveLength(1);
		});
	});

	it('one alerts step at a time: a second one, while the first runs, does nothing', async () => {
		await withTestDb(async (ctx) => {
			await setup(ctx);
			const holder = await ctx.sql.reserve();
			try {
				await holder`SELECT pg_advisory_lock(${ALERTS_LOCK_KEY})`;
				const { send, sent } = sender();
				const result = await runAlerts({
					db: ctx.db as Db,
					sql: ctx.sql,
					today: TODAY,
					now: NOW,
					send
				});
				expect(result.skipped).toBe(true);
				expect(await count(ctx)).toBe(0);
				expect(sent).toEqual([]);
			} finally {
				await holder`SELECT pg_advisory_unlock(${ALERTS_LOCK_KEY})`;
				holder.release();
			}
		});
	});

	it('without VAPID keys the alert centre still fills', async () => {
		await withTestDb(async (ctx) => {
			await setup(ctx);
			const result = await runAlerts({
				db: ctx.db as Db,
				sql: ctx.sql,
				today: TODAY,
				now: NOW,
				send: null
			});
			expect(result.push).toEqual({ users: 0, sent: 0, removed: 0 });
			expect(await count(ctx)).toBe(2);
		});
	});
});
