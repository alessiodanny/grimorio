import { fail, redirect } from '@sveltejs/kit';
import { ADMIN_ACCOUNTS, VAPID_PUBLIC_KEY } from '$app/env/private';
import { alertSettings, setAlertSettings } from '#lib/server/alerts/repo.ts';
import { isAdmin, parseAdminAccounts } from '#lib/server/auth/admin.ts';
import { requireUser } from '#lib/server/auth/guard.ts';
import { deleteSessionCookie } from '#lib/server/auth/handle.ts';
import { providersFor } from '#lib/server/auth/instance.ts';
import { localeOfPath } from '#lib/server/auth/next.ts';
import { invalidateUserSessions } from '#lib/server/auth/session.ts';
import { deleteUser, linkedProviders, renameUser, unlinkProvider } from '#lib/server/auth/users.ts';
import { db } from '#lib/server/db/index.ts';
import {
	deleteSearch,
	listSearches,
	markSearchSeen,
	renameSearch,
	setSearchAlert
} from '#lib/server/searches/repo.ts';
import { searchHref } from '#lib/searches/href.ts';
import { SEARCH_LIMITS } from '#lib/searches/limits.ts';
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
		admin: await isAdmin(db, user.id, parseAdminAccounts(ADMIN_ACCOUNTS)),
		// fase 10 §7: i tipi di avviso, e la chiave per attivare le push su questo dispositivo (null: spente)
		alerts: await alertSettings(db, user.id),
		pushKey: VAPID_PUBLIC_KEY || null,
		// fase 10 §9: le ricerche salvate, con le carte nuove trovate
		searches: (await listSearches(db, user.id)).map((s) => ({
			id: s.id,
			name: s.name,
			query: s.query,
			alert: s.alert,
			href: searchHref(s.query),
			newCount: s.newCount,
			newCards: s.newCards,
			newAt: s.newAt?.toISOString() ?? null
		}))
	};
};

const searchId = (form: FormData) => {
	const id = String(form.get('id') ?? '');
	return /^\d{1,9}$/.test(id) ? Number(id) : null;
};

const home = (url: URL) => `/${localeOfPath(url.pathname) ?? 'en'}`;

export const actions: Actions = {
	/** Fase 10 §7.5: which kinds of alert; a checkbox not sent is off. */
	alerts: async ({ locals, url, request }) => {
		const user = requireUser(locals, url);
		const form = await request.formData();
		await setAlertSettings(db, user.id, {
			wishlist: form.get('wishlist') === 'on',
			searches: form.get('searches') === 'on'
		});
		return { action: 'alerts' as const, ok: true };
	},
	// fase 10 §9: the saved searches; a search of somebody else changes nothing
	searchRename: async ({ locals, url, request }) => {
		const user = requireUser(locals, url);
		const form = await request.formData();
		const id = searchId(form);
		const name = String(form.get('name') ?? '').trim();
		if (id === null || name === '' || name.length > SEARCH_LIMITS.nameLength)
			return fail(400, { action: 'searchRename' as const, id, error: 'name' as const });
		await renameSearch(db, user.id, id, name);
		return { action: 'searchRename' as const, ok: true };
	},
	searchAlert: async ({ locals, url, request }) => {
		const user = requireUser(locals, url);
		const form = await request.formData();
		const id = searchId(form);
		if (id !== null) await setSearchAlert(db, user.id, id, form.get('alert') === 'on');
		return { action: 'searchAlert' as const, ok: true };
	},
	searchSeen: async ({ locals, url, request }) => {
		const user = requireUser(locals, url);
		const id = searchId(await request.formData());
		if (id !== null) await markSearchSeen(db, user.id, id);
		return { action: 'searchSeen' as const, ok: true };
	},
	searchDelete: async ({ locals, url, request }) => {
		const user = requireUser(locals, url);
		const id = searchId(await request.formData());
		if (id !== null) await deleteSearch(db, user.id, id);
		return { action: 'searchDelete' as const, ok: true };
	},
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
