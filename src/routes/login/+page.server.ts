import { error, redirect } from '@sveltejs/kit';
import { LOGIN_ERRORS, type LoginError } from '#lib/server/auth/flow.ts';
import { providersFor, signInEnabled } from '#lib/server/auth/instance.ts';
import { localeOfPath, safeNext } from '#lib/server/auth/next.ts';
import type { PageServerLoad } from './$types';

/** Sign-in page (spec fase 4 §4.2): one button per configured provider; 404 when sign-in is off. */
export const load: PageServerLoad = ({ url, locals }) => {
	if (!signInEnabled()) error(404, 'Not found');
	const next = safeNext(url.searchParams.get('next'));
	if (locals.user) redirect(303, next ?? `/${localeOfPath(url.pathname) ?? 'en'}`);
	const raw = url.searchParams.get('error');
	return {
		providers: [...providersFor(url.origin).keys()],
		next,
		error: LOGIN_ERRORS.includes(raw as LoginError) ? (raw as LoginError) : null
	};
};
