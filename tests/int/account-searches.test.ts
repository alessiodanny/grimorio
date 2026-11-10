import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '../../src/lib/server/auth/session.ts';
import { signIn } from '../../src/lib/server/auth/users.ts';
import type { Db } from '../../src/lib/server/db/client.ts';
import { saveSearch } from '../../src/lib/server/searches/repo.ts';
import { useSeededDb } from './seed';

const state = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('$app/env/public', () => ({ PUBLIC_SITE_URL: 'https://tapped.example' }));
vi.mock('$app/env/private', () => ({
	GOOGLE_CLIENT_ID: undefined,
	GOOGLE_CLIENT_SECRET: undefined,
	DISCORD_CLIENT_ID: undefined,
	DISCORD_CLIENT_SECRET: undefined,
	TAPPED_FAKE_OAUTH: '1',
	ADMIN_ACCOUNTS: undefined,
	VAPID_PUBLIC_KEY: undefined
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
const row = async (id: number) => {
	const [r] = await seeded().ctx.sql<
		{ name: string; alert: boolean; checked_seq: string; new_count: number }[]
	>`
		SELECT name, alert, checked_seq::text AS checked_seq, new_count FROM saved_searches WHERE id = ${id}`;
	return r;
};

describe('saved searches in the account (fase 10 §9)', () => {
	it('lists them with the link to the results and their new cards', async () => {
		const alice = await user('alice');
		const saved = await saveSearch(db, alice.id, { name: 'Draghi', query: 't:dragon c:r' });
		if (saved.result !== 'ok') throw new Error('limit');
		await seeded().ctx.sql`
			UPDATE saved_searches SET new_count = 2, new_at = now(),
				new_cards = ${JSON.stringify([{ oracleId: 'o', name: 'Shivan Dragon', set: 'm10', cn: '1', lang: 'en' }])}::jsonb`;
		const data = (await accountPage.load(event(alice) as never)) as { searches: unknown[] };
		expect(data.searches).toEqual([
			{
				id: saved.id,
				name: 'Draghi',
				query: 't:dragon c:r',
				alert: false,
				href: '/search?q=t%3Adragon%20c%3Ar',
				newCount: 2,
				newCards: [{ oracleId: 'o', name: 'Shivan Dragon', set: 'm10', cn: '1', lang: 'en' }],
				newAt: expect.any(String)
			}
		]);
	});

	it("alert on (from today), rename, seen, delete — one's own only", async () => {
		const alice = await user('alice');
		const bob = await user('bob');
		const saved = await saveSearch(db, alice.id, { name: 'Draghi', query: 't:dragon' });
		if (saved.result !== 'ok') throw new Error('limit');
		const id = String(saved.id);

		await accountPage.actions.searchAlert(event(alice, { id, alert: 'on' }) as never);
		const [{ max }] = await seeded().ctx.sql<{ max: string }[]>`
			SELECT coalesce(max(seq), 0)::text AS max FROM oracle_first_seen`;
		expect(await row(saved.id)).toMatchObject({ alert: true, checked_seq: max });
		await accountPage.actions.searchAlert(event(alice, { id, alert: 'off' }) as never);
		expect((await row(saved.id)).alert).toBe(false);

		const long = await accountPage.actions.searchRename(
			event(alice, { id, name: 'x'.repeat(61) }) as never
		);
		expect((long as { status: number }).status).toBe(400);
		await accountPage.actions.searchRename(event(alice, { id, name: 'Draghi rossi' }) as never);
		expect((await row(saved.id)).name).toBe('Draghi rossi');

		await seeded().ctx.sql`UPDATE saved_searches SET new_count = 4`;
		await accountPage.actions.searchSeen(event(alice, { id }) as never);
		expect((await row(saved.id)).new_count).toBe(0);

		await accountPage.actions.searchDelete(event(bob, { id }) as never);
		expect(await row(saved.id)).toBeDefined();
		await accountPage.actions.searchDelete(event(alice, { id }) as never);
		expect(await row(saved.id)).toBeUndefined();
	});
});
