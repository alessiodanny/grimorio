import { fail, redirect } from '@sveltejs/kit';
import { ADMIN_ACCOUNTS } from '$app/env/private';
import { isAdmin, parseAdminAccounts } from '#lib/server/auth/admin.ts';
import { requireUser } from '#lib/server/auth/guard.ts';
import { deleteSessionCookie } from '#lib/server/auth/handle.ts';
import { providersFor } from '#lib/server/auth/instance.ts';
import { localeOfPath } from '#lib/server/auth/next.ts';
import { invalidateUserSessions } from '#lib/server/auth/session.ts';
import { deleteUser, linkedProviders, renameUser, unlinkProvider } from '#lib/server/auth/users.ts';
import { db } from '#lib/server/db/index.ts';
import type { Actions, PageServerLoad } from './$types';

const ACCOUNT_ERRORS = ['taken', 'provider-linked'] as const;
type AccountError = (typeof ACCOUNT_ERRORS)[number];

/** Account page (spec fase 4 §4.4, §8): name, linked providers, sessions, export, deletion. */
export const load: PageServerLoad = async ({ locals, url }) => {
	const user = requireUser(locals, url);
	const linked = await linkedProviders(db, user.id);
	const configured = [...providersFor(url).keys()];
	const raw = url.searchParams.get('error');
	return {
		displayName: user.displayName,
		linked: linked.map((l) => ({ provider: l.provider, linkedAt: l.linkedAt.toISOString() })),
		linkable: configured.filter((p) => !linked.some((l) => l.provider === p)),
		error: ACCOUNT_ERRORS.includes(raw as AccountError) ? (raw as AccountError) : null,
		// fase 8: il proprietario raggiunge da qui la pagina riservata
		admin: await isAdmin(db, user.id, parseAdminAccounts(ADMIN_ACCOUNTS))
	};
};

const home = (url: URL) => `/${localeOfPath(url.pathname) ?? 'en'}`;

export const actions: Actions = {
	rename: async ({ locals, url, request }) => {
		const user = requireUser(locals, url);
		const name = (await request.formData()).get('name');
		if ((await renameUser(db, user.id, name)) === 'invalid')
			return fail(400, {
				action: 'rename' as const,
				error: 'name' as const,
				name: String(name ?? '')
			});
		return { action: 'rename' as const, ok: true };
	},
	unlink: async ({ locals, url, request }) => {
		const user = requireUser(locals, url);
		const provider = String((await request.formData()).get('provider') ?? '');
		const result = await unlinkProvider(db, user.id, provider);
		if (result !== 'ok') return fail(400, { action: 'unlink' as const, error: result });
		return { action: 'unlink' as const, ok: true };
	},
	logoutAll: async ({ locals, url, cookies }) => {
		const user = requireUser(locals, url);
		await invalidateUserSessions(db, user.id);
		deleteSessionCookie(cookies, url);
		redirect(303, home(url));
	},
	delete: async ({ locals, url, cookies, request }) => {
		const user = requireUser(locals, url);
		if ((await request.formData()).get('confirm') !== 'yes')
			return fail(400, { action: 'delete' as const, error: 'confirm' as const });
		await deleteUser(db, user.id);
		deleteSessionCookie(cookies, url);
		redirect(303, `${home(url)}?deleted=1`);
	}
};
