/**
 * Reads the session cookie and puts the user in `event.locals` (spec fase 4 §4.3). Without the cookie
 * the database is not touched. With a user, HTML responses become `private, no-store`: the header
 * shows the user's name, and no shared cache may keep it.
 */
import type { Cookies } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import type { Db } from '../db/client.ts';
import { SESSION_COOKIE, validateSession } from './session.ts';

/** Secure only over HTTPS: `ORIGIN` is https in production; development and e2e run on plain http. */
const cookieOptions = (url: URL, expires: Date) =>
	({
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: url.protocol === 'https:',
		expires
	}) as const;

export function setSessionCookie(cookies: Cookies, url: URL, token: string, expiresAt: Date): void {
	cookies.set(SESSION_COOKIE, token, cookieOptions(url, expiresAt));
}

export function deleteSessionCookie(cookies: Cookies, url: URL): void {
	cookies.delete(SESSION_COOKIE, { path: '/', secure: url.protocol === 'https:' });
}

export function createSessionHandle(db: () => Db, now: () => Date = () => new Date()): Handle {
	return async ({ event, resolve }) => {
		event.locals.user = null;
		event.locals.sessionId = null;
		const token = event.cookies.get(SESSION_COOKIE);
		if (token) {
			const session = await validateSession(db(), token, now());
			if (session) {
				event.locals.user = session.user;
				event.locals.sessionId = session.sessionId;
				if (session.renewed) setSessionCookie(event.cookies, event.url, token, session.expiresAt);
			} else deleteSessionCookie(event.cookies, event.url);
		}
		const response = await resolve(event);
		if (event.locals.user && response.headers.get('content-type')?.startsWith('text/html')) {
			response.headers.set('cache-control', 'private, no-store');
		}
		return response;
	};
}
