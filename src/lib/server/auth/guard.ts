import { redirect } from '@sveltejs/kit';
import { localeOfPath } from './next.ts';
import type { SessionUser } from './session.ts';

/** The signed-in user, or a redirect to /login that comes back to this page (spec fase 4 §6.1). */
export function requireUser(locals: App.Locals, url: URL): SessionUser {
	if (locals.user) return locals.user;
	const locale = localeOfPath(url.pathname) ?? 'en';
	redirect(303, `/${locale}/login?next=${encodeURIComponent(url.pathname + url.search)}`);
}
