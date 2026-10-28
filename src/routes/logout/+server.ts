import { redirect } from '@sveltejs/kit';
import { deleteSessionCookie } from '#lib/server/auth/handle.ts';
import { localeOfPath } from '#lib/server/auth/next.ts';
import { invalidateSession } from '#lib/server/auth/session.ts';
import { db } from '#lib/server/db/index.ts';
import type { RequestHandler } from './$types';

/** Sign out (spec fase 4 §4.3): POST only, from the form in the header (SvelteKit checks the origin). */
export const POST: RequestHandler = async ({ locals, cookies, url }) => {
	if (locals.sessionId) await invalidateSession(db, locals.sessionId);
	deleteSessionCookie(cookies, url);
	redirect(303, `/${localeOfPath(url.pathname) ?? 'en'}`);
};
