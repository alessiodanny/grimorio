import { isRedirect } from '@sveltejs/kit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '../../src/lib/server/auth/session.ts';
import { signIn } from '../../src/lib/server/auth/users.ts';
import type { Db } from '../../src/lib/server/db/client.ts';
import { unreadCount } from '../../src/lib/server/alerts/repo.ts';
import { useSeededDb } from './seed';

const state = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('$app/env/private', () => ({
	GOOGLE_CLIENT_ID: undefined,
	GOOGLE_CLIENT_SECRET: undefined,
	DISCORD_CLIENT_ID: undefined,
	DISCORD_CLIENT_SECRET: undefined,
	TAPPED_FAKE_OAUTH: '1',
	ANTHROPIC_API_KEY: undefined,
	NL_DAILY_BUDGET_USD: undefined,
	NL_EFFORT: undefined,
	NL_MODEL: undefined,
	NL_RATE_LIMIT_PER_HOUR: undefined,
	TAPPED_FAKE_TRANSLATOR: undefined,
	SCAN_DAILY_BUDGET_USD: undefined,
	SCAN_EFFORT: undefined,
	SCAN_MODEL: undefined
}));
vi.mock('$app/env/public', () => ({ PUBLIC_SITE_URL: 'https://tapped.example' }));
vi.mock('#lib/server/db/index.ts', () => ({
	get db() {
		return state.db;
	}
}));

const layout = await import('../../src/routes/+layout.server.ts');
const page = await import('../../src/routes/notifications/+page.server.ts');

const seeded = useSeededDb();
let db: Db;
beforeEach(() => {
	state.db = db = seeded().ctx.db as Db;
});
afterEach(async () => {
	await seeded().ctx.sql`DELETE FROM users`;
});

async function user(id: string): Promise<SessionUser> {
	const r = await signIn(db, 'fake', { id, name: id }, null, 'Player');
	if (!('userId' in r)) throw new Error('no user');
	return { id: r.userId, displayName: id };
}

async function alert(userId: string, name: string) {
	await seeded().ctx.sql`
		INSERT INTO notifications (user_id, kind, payload)
		VALUES (${userId}, 'search', ${JSON.stringify({ kind: 'search', searchId: 1, name, count: 1, cards: [] })}::jsonb)`;
}

const ORIGIN = 'http://internal.test:5173';
const event = (viewer: SessionUser | null) => ({
	url: new URL('/it/notifications', ORIGIN),
	params: {},
	locals: { user: viewer, sessionId: null },
	setHeaders: () => {},
	depends: () => {}
});

describe('the bell and /notifications (fase 10 §7.1)', () => {
	it('the layout carries the unread count of the signed-in user', async () => {
		const alice = await user('alice');
		const bob = await user('bob');
		await alert(alice.id, 'A');
		await alert(alice.id, 'B');
		await alert(bob.id, 'C');
		expect(await layout.load(event(alice) as never)).toMatchObject({ unreadAlerts: 2 });
		expect(await layout.load(event(null) as never)).toMatchObject({ unreadAlerts: 0 });
	});

	it('opening the page lists the alerts, newest first, and marks them read', async () => {
		const alice = await user('alice');
		const bob = await user('bob');
		await alert(alice.id, 'Old');
		await alert(alice.id, 'New');
		await alert(bob.id, 'Bob');
		const data = (await page.load(event(alice) as never)) as {
			alerts: Array<{ unread: boolean; payload: { name: string } }>;
		};
		expect(data.alerts.map((a) => [a.payload.name, a.unread])).toEqual([
			['New', true],
			['Old', true]
		]);
		expect(await unreadCount(db, alice.id)).toBe(0);
		expect(await unreadCount(db, bob.id)).toBe(1);
	});

	it('asks to sign in', async () => {
		try {
			await page.load(event(null) as never);
			expect.unreachable();
		} catch (err) {
			expect(isRedirect(err) && err.location).toMatch(/\/login\?next=/);
		}
	});
});
