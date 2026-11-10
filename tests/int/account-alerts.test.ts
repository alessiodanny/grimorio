import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '../../src/lib/server/auth/session.ts';
import { signIn } from '../../src/lib/server/auth/users.ts';
import type { Db } from '../../src/lib/server/db/client.ts';
import { alertSettings } from '../../src/lib/server/alerts/repo.ts';
import { useSeededDb } from './seed';

const state = vi.hoisted(() => ({ db: null as unknown, vapid: undefined as string | undefined }));
vi.mock('$app/env/public', () => ({ PUBLIC_SITE_URL: 'https://tapped.example' }));
vi.mock('$app/env/private', () => ({
	GOOGLE_CLIENT_ID: undefined,
	GOOGLE_CLIENT_SECRET: undefined,
	DISCORD_CLIENT_ID: undefined,
	DISCORD_CLIENT_SECRET: undefined,
	TAPPED_FAKE_OAUTH: '1',
	ADMIN_ACCOUNTS: undefined,
	get VAPID_PUBLIC_KEY() {
		return state.vapid;
	}
}));
vi.mock('#lib/server/db/index.ts', () => ({
	get db() {
		return state.db;
	}
}));

const accountPage = await import('../../src/routes/account/+page.server.ts');

const seeded = useSeededDb();
let db: Db;
beforeEach(() => {
	state.db = db = seeded().ctx.db as Db;
	state.vapid = undefined;
});
afterEach(async () => {
	await seeded().ctx.sql`DELETE FROM users`;
});

async function user(id: string): Promise<SessionUser> {
	const r = await signIn(db, 'fake', { id, name: id }, null, 'Player');
	if (!('userId' in r)) throw new Error('no user');
	return { id: r.userId, displayName: id };
}

const ORIGIN = 'http://internal.test:5173';
const event = (viewer: SessionUser, form?: Record<string, string>) => ({
	url: new URL('/it/account', ORIGIN),
	params: {},
	locals: { user: viewer, sessionId: null },
	cookies: { delete: () => {}, set: () => {}, get: () => undefined },
	request: new Request(
		new URL('/it/account', ORIGIN),
		form ? { method: 'POST', body: new URLSearchParams(form) } : {}
	)
});

describe('alert settings in the account (fase 10 §7.5)', () => {
	it('the push key only when it is set; the settings of the user', async () => {
		const alice = await user('alice');
		expect(await accountPage.load(event(alice) as never)).toMatchObject({
			pushKey: null,
			alerts: { wishlist: true, searches: true }
		});
		state.vapid = 'BPublicKey';
		expect(await accountPage.load(event(alice) as never)).toMatchObject({ pushKey: 'BPublicKey' });
	});

	it('turns a kind off and on', async () => {
		const alice = await user('alice');
		await accountPage.actions.alerts(event(alice, { searches: 'on' }) as never);
		expect(await alertSettings(db, alice.id)).toEqual({ wishlist: false, searches: true });
		await accountPage.actions.alerts(event(alice, { wishlist: 'on', searches: 'on' }) as never);
		expect(await alertSettings(db, alice.id)).toEqual({ wishlist: true, searches: true });
	});
});
