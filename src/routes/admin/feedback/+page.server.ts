import { error, fail } from '@sveltejs/kit';
import { ADMIN_ACCOUNTS } from '$app/env/private';
import { isAdmin, parseAdminAccounts } from '#lib/server/auth/admin.ts';
import { db } from '#lib/server/db/index.ts';
import type { FeedbackStatus } from '#lib/server/db/schema.ts';
import {
	deleteFeedback,
	FEEDBACK_STATUSES,
	listFeedback,
	setFeedbackStatus,
	siteNumbers
} from '#lib/server/feedback/repo.ts';
import type { Actions, PageServerLoad } from './$types';

/** Everyone but the owner gets a 404, as if the page did not exist (spec fase 8 §2). */
async function requireAdmin(locals: App.Locals) {
	if (!(await isAdmin(db, locals.user?.id, parseAdminAccounts(ADMIN_ACCOUNTS))))
		error(404, 'Not found');
}

/** The owner's page (spec fase 8 §5): the site's numbers and the suggestions. */
export const load: PageServerLoad = async ({ locals, url, setHeaders }) => {
	setHeaders({ 'cache-control': 'private, no-store' });
	await requireAdmin(locals);
	const which = url.searchParams.get('show') === 'all' ? 'all' : 'new';
	const [items, numbers] = await Promise.all([listFeedback(db, which), siteNumbers(db)]);
	return { which, items, numbers };
};

const idOf = (form: FormData) => {
	const id = Number(form.get('id'));
	return Number.isSafeInteger(id) && id > 0 ? id : null;
};

export const actions: Actions = {
	status: async ({ locals, request }) => {
		await requireAdmin(locals);
		const form = await request.formData();
		const id = idOf(form);
		const status = form.get('status');
		if (id === null || !FEEDBACK_STATUSES.includes(status as FeedbackStatus))
			return fail(400, { error: 'invalid' as const });
		if (!(await setFeedbackStatus(db, id, status as FeedbackStatus))) error(404, 'Not found');
	},
	delete: async ({ locals, request }) => {
		await requireAdmin(locals);
		const id = idOf(await request.formData());
		if (id === null) return fail(400, { error: 'invalid' as const });
		if (!(await deleteFeedback(db, id))) error(404, 'Not found');
	}
};
