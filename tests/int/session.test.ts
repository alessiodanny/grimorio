import type { Cookies, RequestEvent } from '@sveltejs/kit';
import { describe, expect, it } from 'vitest';
import { createSessionHandle } from '../../src/lib/server/auth/handle.ts';
import {
	createSession,
	invalidateSession,
	invalidateUserSessions,
	purgeSessions,
	SESSION_COOKIE,
	sessionIdOf,
	validateSession
} from '../../src/lib/server/auth/session.ts';
import type { Db } from '../../src/lib/server/db/client.ts';
import { withTestDb, type TestDbContext } from './setup';

const DAY = 86_400_000;
const T0 = new Date('2026-11-01T12:00:00Z');
const at = (days: number) => new Date(T0.getTime() + days * DAY);

async function newUser(ctx: TestDbContext, name = 'Jace') {
	const [{ id }] = await ctx.sql<{ id: string }[]>`
		INSERT INTO users (display_name) VALUES (${name}) RETURNING id`;
	return id;
}

const sessionCount = async (ctx: TestDbContext) =>
	(await ctx.sql<{ n: number }[]>`SELECT count(*)::int AS n FROM sessions`)[0].n;

describe('sessions', () => {
	it('store only the hash of the token', async () => {
		await withTestDb(async (ctx) => {
			const userId = await newUser(ctx);
			const { token, expiresAt } = await createSession(ctx.db, userId, T0);
			expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
			expect(expiresAt).toEqual(at(30));
			const rows = await ctx.sql<{ id: string }[]>`SELECT id FROM sessions`;
			expect(rows).toEqual([{ id: sessionIdOf(token) }]);
			expect(rows[0].id).not.toContain(token);
			expect(sessionIdOf(token)).toMatch(/^[0-9a-f]{64}$/);
		});
	});

	it('validate, renew under 15 days left, and expire', async () => {
		await withTestDb(async (ctx) => {
			const userId = await newUser(ctx);
			const { token } = await createSession(ctx.db, userId, T0);

			const early = await validateSession(ctx.db, token, at(14));
			expect(early).toMatchObject({ user: { id: userId, displayName: 'Jace' }, renewed: false });
			expect(early!.expiresAt).toEqual(at(30));

			const late = await validateSession(ctx.db, token, at(16));
			expect(late).toMatchObject({ renewed: true });
			expect(late!.expiresAt).toEqual(at(46));

			expect(await validateSession(ctx.db, token, at(46))).toBeNull();
			expect(await sessionCount(ctx)).toBe(0);
		});
	});

	it('reject unknown and malformed tokens', async () => {
		await withTestDb(async (ctx) => {
			await createSession(ctx.db, await newUser(ctx), T0);
			expect(await validateSession(ctx.db, 'x'.repeat(43), T0)).toBeNull();
			expect(await validateSession(ctx.db, 'short', T0)).toBeNull();
			expect(await validateSession(ctx.db, "'; DROP TABLE sessions; --", T0)).toBeNull();
			expect(await sessionCount(ctx)).toBe(1);
		});
	});

	it('sign out one session or all of a user', async () => {
		await withTestDb(async (ctx) => {
			const jace = await newUser(ctx, 'Jace');
			const liliana = await newUser(ctx, 'Liliana');
			const a = await createSession(ctx.db, jace, T0);
			const b = await createSession(ctx.db, jace, T0);
			const c = await createSession(ctx.db, liliana, T0);
			await invalidateSession(ctx.db, sessionIdOf(a.token));
			expect(await validateSession(ctx.db, a.token, T0)).toBeNull();
			expect(await validateSession(ctx.db, b.token, T0)).not.toBeNull();
			await invalidateUserSessions(ctx.db, jace);
			expect(await validateSession(ctx.db, b.token, T0)).toBeNull();
			expect(await validateSession(ctx.db, c.token, T0)).not.toBeNull();
		});
	});

	it('purge expired sessions only', async () => {
		await withTestDb(async (ctx) => {
			const userId = await newUser(ctx);
			await createSession(ctx.db, userId, at(-40));
			const fresh = await createSession(ctx.db, userId, T0);
			expect(await purgeSessions(ctx.sql, T0)).toBe(1);
			expect(await validateSession(ctx.db, fresh.token, T0)).not.toBeNull();
		});
	});
});

/** Cookies as SvelteKit's, recording what the handle writes. */
function fakeCookies(initial: Record<string, string>) {
	const jar = new Map(Object.entries(initial));
	const writes: Array<{ name: string; value: string; opts: Record<string, unknown> }> = [];
	const cookies = {
		get: (name: string) => jar.get(name),
		set: (name: string, value: string, opts: Record<string, unknown>) => {
			jar.set(name, value);
			writes.push({ name, value, opts });
		},
		delete: (name: string, opts: Record<string, unknown>) => {
			jar.delete(name);
			writes.push({ name, value: '', opts });
		}
	} as unknown as Cookies;
	return { cookies, writes };
}

async function runHandle(
	db: () => Db,
	cookie: string | undefined,
	opts: { now?: Date; contentType?: string; url?: string } = {}
) {
	const { cookies, writes } = fakeCookies(cookie ? { [SESSION_COOKIE]: cookie } : {});
	const event = {
		cookies,
		url: new URL(opts.url ?? 'http://localhost/it/search'),
		locals: {}
	} as unknown as RequestEvent;
	const handle = createSessionHandle(db, () => opts.now ?? T0);
	const response = await handle({
		event,
		resolve: async () =>
			new Response('<html></html>', {
				headers: {
					'content-type': opts.contentType ?? 'text/html; charset=utf-8',
					'cache-control': 'public, max-age=60'
				}
			})
	});
	return { response, locals: event.locals, writes };
}

describe('session handle', () => {
	it('does not touch the database without the cookie', async () => {
		const { response, locals, writes } = await runHandle(() => {
			throw new Error('database used');
		}, undefined);
		expect(locals).toEqual({ user: null, sessionId: null });
		expect(writes).toEqual([]);
		expect(response.headers.get('cache-control')).toBe('public, max-age=60');
	});

	it('puts the user in locals and makes HTML private', async () => {
		await withTestDb(async (ctx) => {
			const userId = await newUser(ctx);
			const { token } = await createSession(ctx.db, userId, T0);
			const { response, locals, writes } = await runHandle(() => ctx.db, token);
			expect(locals).toEqual({
				user: { id: userId, displayName: 'Jace' },
				sessionId: sessionIdOf(token)
			});
			expect(writes).toEqual([]);
			expect(response.headers.get('cache-control')).toBe('private, no-store');

			const json = await runHandle(() => ctx.db, token, { contentType: 'application/json' });
			expect(json.response.headers.get('cache-control')).toBe('public, max-age=60');
		});
	});

	it('rewrites the cookie when renewed, with the attributes of the spec', async () => {
		await withTestDb(async (ctx) => {
			const { token } = await createSession(ctx.db, await newUser(ctx), T0);
			const { writes } = await runHandle(() => ctx.db, token, { now: at(20) });
			expect(writes).toEqual([
				{
					name: SESSION_COOKIE,
					value: token,
					opts: { path: '/', httpOnly: true, sameSite: 'lax', secure: false, expires: at(50) }
				}
			]);
			const https = await runHandle(() => ctx.db, token, {
				now: at(40),
				url: 'https://tapped.example/it'
			});
			expect(https.writes[0].opts).toMatchObject({ secure: true, httpOnly: true });
		});
	});

	it('deletes an invalid cookie and leaves the response public', async () => {
		await withTestDb(async (ctx) => {
			const { response, locals, writes } = await runHandle(() => ctx.db, 'y'.repeat(43));
			expect(locals).toEqual({ user: null, sessionId: null });
			expect(writes).toEqual([
				{ name: SESSION_COOKIE, value: '', opts: { path: '/', secure: false } }
			]);
			expect(response.headers.get('cache-control')).toBe('public, max-age=60');
		});
	});
});
