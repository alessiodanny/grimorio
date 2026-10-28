import { isHttpError, isRedirect, type Cookies } from '@sveltejs/kit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { completeOAuth, startOAuth } from '../../src/lib/server/auth/flow.ts';
import {
	fakeProvider,
	type OAuthProvider,
	type ProviderId
} from '../../src/lib/server/auth/providers.ts';
import {
	SESSION_COOKIE,
	validateSession,
	type SessionUser
} from '../../src/lib/server/auth/session.ts';
import type { Db } from '../../src/lib/server/db/client.ts';
import { withTestDb, type TestDbContext } from './setup';

// The routes read the providers from the environment and the database from the app module.
const state = vi.hoisted(() => ({
	env: { TAPPED_FAKE_OAUTH: '1' } as Record<string, string | undefined>,
	db: null as unknown
}));
vi.mock('$app/env/public', () => ({ PUBLIC_SITE_URL: undefined }));
vi.mock('$app/env/private', () => ({
	get GOOGLE_CLIENT_ID() {
		return state.env.GOOGLE_CLIENT_ID;
	},
	get GOOGLE_CLIENT_SECRET() {
		return state.env.GOOGLE_CLIENT_SECRET;
	},
	get DISCORD_CLIENT_ID() {
		return state.env.DISCORD_CLIENT_ID;
	},
	get DISCORD_CLIENT_SECRET() {
		return state.env.DISCORD_CLIENT_SECRET;
	},
	get TAPPED_FAKE_OAUTH() {
		return state.env.TAPPED_FAKE_OAUTH;
	}
}));
vi.mock('#lib/server/db/index.ts', () => ({
	get db() {
		return state.db;
	}
}));

const { GET: startRoute } = await import('../../src/routes/auth/[provider]/+server.ts');
const { GET: callbackRoute } = await import('../../src/routes/auth/[provider]/callback/+server.ts');
const fakePage = await import('../../src/routes/auth/fake-provider/+server.ts');
const logout = await import('../../src/routes/logout/+server.ts');
const { load: loginLoad } = await import('../../src/routes/login/+page.server.ts');

const ORIGIN = 'http://localhost:4173';

/** A browser's cookie jar, shared by the calls of one test. */
function jar() {
	const values = new Map<string, string>();
	const cookies = {
		get: (name: string) => values.get(name),
		set: (name: string, value: string) => void values.set(name, value),
		delete: (name: string) => void values.delete(name)
	} as unknown as Cookies;
	return { values, cookies };
}

type Jar = ReturnType<typeof jar>;

function event(path: string, j: Jar, params: object, user: SessionUser | null = null) {
	return {
		url: new URL(path, ORIGIN),
		cookies: j.cookies,
		params,
		locals: { user, sessionId: null },
		request: new Request(new URL(path, ORIGIN), {
			headers: { 'accept-language': 'it-IT,it;q=0.9' }
		})
	};
}

/** The location of the redirect a route throws. */
async function location(run: () => unknown): Promise<string> {
	try {
		await run();
	} catch (err) {
		if (isRedirect(err)) return err.location;
		throw err;
	}
	throw new Error('no redirect');
}

async function status(run: () => unknown): Promise<number> {
	try {
		await run();
	} catch (err) {
		if (isHttpError(err)) return err.status;
		throw err;
	}
	return 200;
}

/** Full round trip with the fake provider: start, then callback with the given code. */
async function roundTrip(j: Jar, code: string, next?: string, user: SessionUser | null = null) {
	const start = await location(() =>
		startRoute(
			event(`/auth/fake${next ? `?next=${encodeURIComponent(next)}` : ''}`, j, {
				provider: 'fake'
			}) as never
		)
	);
	const stateParam = new URL(start).searchParams.get('state')!;
	return location(() =>
		callbackRoute(
			event(
				`/auth/fake/callback?state=${stateParam}&code=${encodeURIComponent(code)}`,
				j,
				{ provider: 'fake' },
				user
			) as never
		)
	);
}

const count = async (ctx: TestDbContext, table: string) =>
	(await ctx.sql<{ n: number }[]>`SELECT count(*)::int AS n FROM ${ctx.sql(table)}`)[0].n;

async function userOf(ctx: TestDbContext, j: Jar) {
	const token = j.values.get(SESSION_COOKIE);
	return token ? validateSession(ctx.db as Db, token) : null;
}

beforeEach(() => {
	state.env = { TAPPED_FAKE_OAUTH: '1' };
});
afterEach(() => vi.restoreAllMocks());

describe('sign-in round trip', () => {
	it('creates the user, opens a session and goes back to next', async () => {
		await withTestDb(async (ctx) => {
			state.db = ctx.db;
			const j = jar();
			const start = await location(() =>
				startRoute(
					event('/auth/fake?next=%2Fit%2Fsearch%3Fq%3Da', j, { provider: 'fake' }) as never
				)
			);
			expect(start).toMatch(/^http:\/\/localhost:4173\/auth\/fake-provider\?state=/);
			expect(j.values.has('tapped_oauth')).toBe(true);
			const stateParam = new URL(start).searchParams.get('state')!;

			const back = await location(() =>
				callbackRoute(
					event(`/auth/fake/callback?state=${stateParam}&code=alice:Alice`, j, {
						provider: 'fake'
					}) as never
				)
			);
			expect(back).toBe('/it/search?q=a');
			expect(j.values.has('tapped_oauth')).toBe(false);
			expect((await userOf(ctx, j))?.user.displayName).toBe('Alice');

			// a second sign-in finds the same user
			const again = jar();
			expect(await roundTrip(again, 'alice:Someone else')).toBe('/it');
			expect((await userOf(ctx, again))?.user.id).toBe((await userOf(ctx, j))?.user.id);
			expect(await count(ctx, 'users')).toBe(1);
		});
	});

	it('names a user without a provider name in the page language', async () => {
		await withTestDb(async (ctx) => {
			state.db = ctx.db;
			const j = jar();
			await roundTrip(j, 'nameless', '/en/sets');
			expect((await userOf(ctx, j))?.user.displayName).toBe('Player');
		});
	});

	it('refuses a wrong state, a missing cookie and a denied authorization, without a session', async () => {
		await withTestDb(async (ctx) => {
			state.db = ctx.db;
			const j = jar();
			await location(() =>
				startRoute(event('/auth/fake?next=%2Fen%2Fsets', j, { provider: 'fake' }) as never)
			);
			expect(
				await location(() =>
					callbackRoute(
						event('/auth/fake/callback?state=forged&code=eve:Eve', j, { provider: 'fake' }) as never
					)
				)
			).toBe('/en/login?error=state&next=%2Fen%2Fsets');
			// the cookie went with the failed attempt: replaying the right state fails too
			expect(
				await location(() =>
					callbackRoute(
						event('/auth/fake/callback?state=x&code=eve:Eve', jar(), { provider: 'fake' }) as never
					)
				)
			).toBe('/it/login?error=state');
			const denied = jar();
			await location(() => startRoute(event('/auth/fake', denied, { provider: 'fake' }) as never));
			expect(
				await location(() =>
					callbackRoute(
						event('/auth/fake/callback?error=access_denied', denied, { provider: 'fake' }) as never
					)
				)
			).toBe('/it/login?error=denied');
			expect(await count(ctx, 'users')).toBe(0);
			expect(await count(ctx, 'sessions')).toBe(0);
		});
	});

	it('turns a provider failure into an error code, logged without details of the user', async () => {
		await withTestDb(async (ctx) => {
			state.db = ctx.db;
			const log = vi.spyOn(console, 'error').mockImplementation(() => {});
			expect(await roundTrip(jar(), 'not valid:x')).toBe('/it/login?error=failed');
			expect(log).toHaveBeenCalledWith('[auth] fake: invalid code');
			expect(await count(ctx, 'users')).toBe(0);
		});
	});

	it('serves the fake provider page apart from the start route, with the state escaped', async () => {
		// /auth/fake is the start route of the fake provider: its "provider" page must live elsewhere
		const res = await fakePage.GET(event('/auth/fake-provider?state=a"b<c', jar(), {}) as never);
		const html = await res.text();
		expect(html).toContain('action="/auth/fake/callback"');
		expect(html).toContain('name="state" value="a&#34;b&#60;c"');
	});

	it('answers 404 for providers that are not configured', async () => {
		expect(
			await status(() => startRoute(event('/auth/google', jar(), { provider: 'google' }) as never))
		).toBe(404);
		expect(
			await status(() =>
				startRoute(event('/auth/twitter', jar(), { provider: 'twitter' }) as never)
			)
		).toBe(404);
		state.env = {};
		expect(
			await status(() => startRoute(event('/auth/fake', jar(), { provider: 'fake' }) as never))
		).toBe(404);
		expect(
			await status(() => fakePage.GET(event('/auth/fake-provider?state=x', jar(), {}) as never))
		).toBe(404);
	});
});

describe('linking a second provider', () => {
	// A second provider is needed: the fake one under another id.
	const providers = (): Map<ProviderId, OAuthProvider> =>
		new Map<ProviderId, OAuthProvider>([
			['fake', fakeProvider(ORIGIN)],
			['google', { ...fakeProvider(ORIGIN), id: 'google' }]
		]);

	async function trip(
		ctx: TestDbContext,
		provider: ProviderId,
		code: string,
		user: SessionUser | null
	) {
		const j = jar();
		const start = startOAuth(
			event(`/auth/${provider}?next=%2Fit%2Faccount`, j, { provider }) as never,
			providers()
		);
		const stateParam = new URL(start).searchParams.get('state')!;
		const back = await completeOAuth(
			event(
				`/auth/${provider}/callback?state=${stateParam}&code=${code}`,
				j,
				{ provider },
				user
			) as never,
			providers(),
			ctx.db as Db
		);
		return { back, j };
	}

	it('links, refuses a provider account of another user and a second account of the same provider', async () => {
		await withTestDb(async (ctx) => {
			const alice = await trip(ctx, 'fake', 'alice:Alice', null);
			const aliceUser = (await userOf(ctx, alice.j))!.user;
			const bob = await trip(ctx, 'fake', 'bob:Bob', null);
			const bobUser = (await userOf(ctx, bob.j))!.user;

			const linked = await trip(ctx, 'google', 'g-alice:Alice G', aliceUser);
			expect(linked.back).toBe('/it/account');
			expect(linked.j.values.has(SESSION_COOKIE)).toBe(false); // the open session stays
			expect(await count(ctx, 'accounts')).toBe(3);

			expect((await trip(ctx, 'google', 'g-alice:x', bobUser)).back).toBe(
				'/it/account?error=taken'
			);
			expect((await trip(ctx, 'fake', 'bob2:x', bobUser)).back).toBe(
				'/it/account?error=provider-linked'
			);
			expect(await count(ctx, 'accounts')).toBe(3);

			// signing in with the linked provider opens Alice's account
			const viaGoogle = await trip(ctx, 'google', 'g-alice:x', null);
			expect((await userOf(ctx, viaGoogle.j))!.user.id).toBe(aliceUser.id);
		});
	});
});

describe('logout and login page', () => {
	it('logs out with POST only, deleting session and cookie', async () => {
		await withTestDb(async (ctx) => {
			state.db = ctx.db;
			const j = jar();
			await roundTrip(j, 'alice:Alice');
			const session = (await userOf(ctx, j))!;
			expect('GET' in logout).toBe(false);
			const back = await location(() =>
				logout.POST({
					...event('/it/logout', j, {}, session.user),
					locals: { user: session.user, sessionId: session.sessionId }
				} as never)
			);
			expect(back).toBe('/it');
			expect(j.values.has(SESSION_COOKIE)).toBe(false);
			expect(await count(ctx, 'sessions')).toBe(0);
		});
	});

	it('lists the providers, keeps a safe next and the error, and is 404 when sign-in is off', async () => {
		const load = (path: string, user: SessionUser | null = null) =>
			loginLoad({ url: new URL(path, ORIGIN), locals: { user, sessionId: null } } as never);
		expect(await load('/it/login?next=%2Fit%2Fsets&error=state')).toEqual({
			providers: ['fake'],
			next: '/it/sets',
			error: 'state'
		});
		expect(await load('/it/login?next=%2F%2Fevil.example&error=boom')).toEqual({
			providers: ['fake'],
			next: null,
			error: null
		});
		expect(
			await location(() => load('/en/login?next=%2Fen%2Fsets', { id: 'u', displayName: 'A' }))
		).toBe('/en/sets');
		expect(await location(() => load('/it/login', { id: 'u', displayName: 'A' }))).toBe('/it');
		state.env = {};
		expect(await status(() => load('/it/login'))).toBe(404);
	});
});
