import { isRedirect, type Cookies } from '@sveltejs/kit';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
	createSession,
	SESSION_COOKIE,
	validateSession
} from '../../src/lib/server/auth/session.ts';
import {
	cleanDisplayName,
	deleteUser,
	exportUser,
	renameUser,
	signIn,
	unlinkProvider
} from '../../src/lib/server/auth/users.ts';
import type { Db } from '../../src/lib/server/db/client.ts';
import { withTestDb, type TestDbContext } from './setup';

const state = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('$app/env/public', () => ({ PUBLIC_SITE_URL: undefined }));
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

const page = await import('../../src/routes/account/+page.server.ts');
const exportRoute = await import('../../src/routes/account/export/+server.ts');

const ORIGIN = 'http://localhost:4173';

async function newUser(ctx: TestDbContext, id: string, name: string) {
	const result = await signIn(ctx.db as Db, 'fake', { id, name }, null, 'Player');
	if (!('userId' in result)) throw new Error('signIn failed');
	return { id: result.userId, displayName: name };
}

async function addDeck(ctx: TestDbContext, userId: string, deckId: string, visibility = 'public') {
	await ctx.sql`INSERT INTO decks (id, user_id, name, visibility) VALUES (${deckId}, ${userId}, 'Burn', ${visibility})`;
	await ctx.sql`
		INSERT INTO deck_cards (deck_id, board, oracle_id, card_name, quantity)
		VALUES (${deckId}, 'main', gen_random_uuid(), 'Lightning Bolt', 4)`;
}

const count = async (ctx: TestDbContext, table: string, userId?: string) =>
	(
		await ctx.sql<{ n: number }[]>`
			SELECT count(*)::int AS n FROM ${ctx.sql(table)}
			${userId ? ctx.sql`WHERE user_id = ${userId}` : ctx.sql``}`
	)[0].n;

function jar(initial: Record<string, string> = {}) {
	const values = new Map(Object.entries(initial));
	return {
		values,
		cookies: {
			get: (n: string) => values.get(n),
			set: (n: string, v: string) => void values.set(n, v),
			delete: (n: string) => void values.delete(n)
		} as unknown as Cookies
	};
}

function form(fields: Record<string, string>) {
	const body = new URLSearchParams(fields);
	return new Request(`${ORIGIN}/it/account`, { method: 'POST', body });
}

async function outcome(run: () => unknown) {
	try {
		return { result: await run() };
	} catch (err) {
		if (isRedirect(err)) return { redirect: err.location };
		throw err;
	}
}

beforeEach(() => {
	state.db = null;
});

describe('account functions', () => {
	it('rename within 2–40 characters', async () => {
		await withTestDb(async (ctx) => {
			const user = await newUser(ctx, 'alice', 'Alice');
			expect(cleanDisplayName('  Jace   the  Mind ')).toBe('Jace the Mind');
			for (const bad of ['', ' a ', 'x'.repeat(41), 42, null])
				expect(await renameUser(ctx.db as Db, user.id, bad), String(bad)).toBe('invalid');
			expect(await renameUser(ctx.db as Db, user.id, 'Jace')).toBe('ok');
			const [{ display_name }] = await ctx.sql`SELECT display_name FROM users`;
			expect(display_name).toBe('Jace');
		});
	});

	it('never unlink the last provider', async () => {
		await withTestDb(async (ctx) => {
			const user = await newUser(ctx, 'alice', 'Alice');
			expect(await unlinkProvider(ctx.db as Db, user.id, 'fake')).toBe('last');
			expect(await unlinkProvider(ctx.db as Db, user.id, 'google')).toBe('not-linked');
			await signIn(ctx.db as Db, 'google', { id: 'g1', name: '' }, user, 'Player');
			expect(await unlinkProvider(ctx.db as Db, user.id, 'fake')).toBe('ok');
			expect(await unlinkProvider(ctx.db as Db, user.id, 'google')).toBe('last');
		});
	});

	it('export account, providers and decks, without session hashes', async () => {
		await withTestDb(async (ctx) => {
			const user = await newUser(ctx, 'alice', 'Alice');
			await addDeck(ctx, user.id, 'abcdefghij');
			const { token } = await createSession(ctx.db as Db, user.id);
			const data = await exportUser(ctx.db as Db, user.id, new Date('2026-11-02T10:00:00Z'));
			expect(data).toMatchObject({
				version: 1,
				exportedAt: '2026-11-02T10:00:00.000Z',
				account: {
					displayName: 'Alice',
					providers: [{ provider: 'fake', providerUserId: 'alice' }]
				},
				decks: [
					{
						id: 'abcdefghij',
						name: 'Burn',
						visibility: 'public',
						cards: [{ board: 'main', cardName: 'Lightning Bolt', quantity: 4, printingId: null }]
					}
				]
			});
			const text = JSON.stringify(data);
			const [{ id: hash }] = await ctx.sql`SELECT id FROM sessions`;
			expect(text).not.toContain(hash);
			expect(text).not.toContain(token);
		});
	});

	it('export the collection too, with set and number of the printings', async () => {
		await withTestDb(async (ctx) => {
			const user = await newUser(ctx, 'alice', 'Alice');
			const printing = '33333333-3333-4333-8333-333333333333';
			await ctx.sql`
				INSERT INTO collection_items (user_id, printing_id, oracle_id, card_name, finish, lang, condition, quantity)
				VALUES (${user.id}, ${printing}, gen_random_uuid(), 'Sol Ring', 'foil', 'it', 'SP', 2)`;
			const data = await exportUser(ctx.db as Db, user.id);
			expect(data.collection).toEqual([
				{
					cardName: 'Sol Ring',
					printingId: printing,
					set: null,
					collectorNumber: null,
					finish: 'foil',
					lang: 'it',
					condition: 'SP',
					quantity: 2,
					addedAt: expect.any(String),
					updatedAt: expect.any(String)
				}
			]);
			await deleteUser(ctx.db as Db, user.id);
			expect(await count(ctx, 'collection_items')).toBe(0);
		});
	});

	it('export the notifications and how many push devices (fase 10 §7)', async () => {
		await withTestDb(async (ctx) => {
			const user = await newUser(ctx, 'alice', 'Alice');
			await ctx.sql`
				INSERT INTO notifications (user_id, kind, payload)
				VALUES (${user.id}, 'search', ${JSON.stringify({ kind: 'search', searchId: 1, name: 'Draghi', count: 2, cards: [] })}::jsonb)`;
			await ctx.sql`
				INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, locale)
				VALUES (${user.id}, 'https://push.example/x', 'p', 'a', 'it')`;
			const data = await exportUser(ctx.db as Db, user.id);
			expect(data.notifications).toEqual([
				{
					kind: 'search',
					payload: { kind: 'search', searchId: 1, name: 'Draghi', count: 2, cards: [] },
					createdAt: expect.any(String),
					readAt: null
				}
			]);
			expect(data.pushDevices).toBe(1);
			expect(JSON.stringify(data)).not.toContain('push.example');
		});
	});

	it('export the saved searches too (fase 10 §9)', async () => {
		await withTestDb(async (ctx) => {
			const user = await newUser(ctx, 'alice', 'Alice');
			await ctx.sql`
				INSERT INTO saved_searches (user_id, name, query, alert)
				VALUES (${user.id}, 'Draghi', 't:dragon', true)`;
			const data = await exportUser(ctx.db as Db, user.id);
			expect(data.savedSearches).toEqual([
				{ name: 'Draghi', query: 't:dragon', alert: true, createdAt: expect.any(String) }
			]);
		});
	});

	it('export the wishlist too (fase 10 §8)', async () => {
		await withTestDb(async (ctx) => {
			const user = await newUser(ctx, 'alice', 'Alice');
			await ctx.sql`
				INSERT INTO wishlist_items (user_id, oracle_id, printing_id, foil, card_name, below_cents, drop_percent)
				VALUES (${user.id}, gen_random_uuid(), NULL, true, 'Sol Ring', 450, 20)`;
			const data = await exportUser(ctx.db as Db, user.id);
			expect(data.wishlist).toEqual([
				{
					cardName: 'Sol Ring',
					printingId: null,
					set: null,
					collectorNumber: null,
					foil: true,
					belowCents: 450,
					dropPercent: 20,
					addedAt: expect.any(String)
				}
			]);
		});
	});

	it('delete a user with everything, leaving the others alone', async () => {
		await withTestDb(async (ctx) => {
			const alice = await newUser(ctx, 'alice', 'Alice');
			const bob = await newUser(ctx, 'bob', 'Bob');
			await addDeck(ctx, alice.id, 'aaaaaaaaaa');
			await addDeck(ctx, bob.id, 'bbbbbbbbbb');
			await createSession(ctx.db as Db, alice.id);
			await createSession(ctx.db as Db, bob.id);
			await deleteUser(ctx.db as Db, alice.id);
			for (const table of ['accounts', 'sessions', 'decks']) {
				expect(await count(ctx, table, alice.id), table).toBe(0);
				expect(await count(ctx, table, bob.id), table).toBe(1);
			}
			expect(await count(ctx, 'deck_cards')).toBe(1);
			expect(await count(ctx, 'users')).toBe(1);
		});
	});
});

describe('account page', () => {
	const event = (
		path: string,
		user: { id: string; displayName: string } | null,
		extra: object = {}
	) => ({
		url: new URL(path, ORIGIN),
		locals: { user, sessionId: null },
		cookies: jar().cookies,
		...extra
	});

	it('sends visitors without a session to login and back', async () => {
		expect(await outcome(() => page.load(event('/it/account', null) as never))).toEqual({
			redirect: '/it/login?next=%2Fit%2Faccount'
		});
		expect(
			await outcome(() => exportRoute.GET(event('/en/account/export', null) as never))
		).toEqual({
			redirect: '/en/login?next=%2Fen%2Faccount%2Fexport'
		});
	});

	it('shows linked and linkable providers and a known error', async () => {
		await withTestDb(async (ctx) => {
			state.db = ctx.db;
			const user = await newUser(ctx, 'alice', 'Alice');
			const data = (await page.load(event('/it/account?error=taken', user) as never)) as Record<
				string,
				unknown
			>;
			expect(data).toMatchObject({ displayName: 'Alice', linkable: [], error: 'taken' });
			expect(data.linked).toEqual([{ provider: 'fake', linkedAt: expect.any(String) }]);
			const other = (await page.load(event('/it/account?error=boom', user) as never)) as Record<
				string,
				unknown
			>;
			expect(other.error).toBeNull();
		});
	});

	it('renames, refuses to delete without confirmation, deletes with it', async () => {
		await withTestDb(async (ctx) => {
			state.db = ctx.db;
			const user = await newUser(ctx, 'alice', 'Alice');
			await addDeck(ctx, user.id, 'abcdefghij');
			const rename = await outcome(() =>
				page.actions.rename(event('/it/account', user, { request: form({ name: 'J' }) }) as never)
			);
			expect(rename.result).toMatchObject({
				status: 400,
				data: { action: 'rename', error: 'name' }
			});

			const refused = await outcome(() =>
				page.actions.delete(event('/it/account', user, { request: form({}) }) as never)
			);
			expect(refused.result).toMatchObject({ status: 400, data: { error: 'confirm' } });
			expect(await count(ctx, 'users')).toBe(1);

			const { token } = await createSession(ctx.db as Db, user.id);
			const cookies = jar({ [SESSION_COOKIE]: token });
			const deleted = await outcome(() =>
				page.actions.delete({
					...event('/it/account', user, { request: form({ confirm: 'yes' }) }),
					cookies: cookies.cookies
				} as never)
			);
			expect(deleted).toEqual({ redirect: '/it?deleted=1' });
			expect(cookies.values.has(SESSION_COOKIE)).toBe(false);
			expect(await validateSession(ctx.db as Db, token)).toBeNull();
			for (const table of ['users', 'accounts', 'decks', 'deck_cards', 'sessions'])
				expect(await count(ctx, table), table).toBe(0);
		});
	});

	it('signs out everywhere', async () => {
		await withTestDb(async (ctx) => {
			state.db = ctx.db;
			const user = await newUser(ctx, 'alice', 'Alice');
			await createSession(ctx.db as Db, user.id);
			await createSession(ctx.db as Db, user.id);
			const result = await outcome(() =>
				page.actions.logoutAll(event('/en/account', user, { request: form({}) }) as never)
			);
			expect(result).toEqual({ redirect: '/en' });
			expect(await count(ctx, 'sessions')).toBe(0);
		});
	});

	it('downloads the export as an attachment that no cache keeps', async () => {
		await withTestDb(async (ctx) => {
			state.db = ctx.db;
			const user = await newUser(ctx, 'alice', 'Alice');
			const res = (await exportRoute.GET(event('/it/account/export', user) as never)) as Response;
			expect(res.headers.get('content-disposition')).toMatch(
				/^attachment; filename="tapped-\d{4}-\d{2}-\d{2}\.json"$/
			);
			expect(res.headers.get('cache-control')).toBe('no-store');
			expect((await res.json()).account.displayName).toBe('Alice');
		});
	});
});
