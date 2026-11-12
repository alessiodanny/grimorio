import { error } from '@sveltejs/kit';
import { ADMIN_ACCOUNTS } from '$app/env/private';
import { db } from '../db/index.ts';
import { isAdmin, parseAdminAccounts } from './admin.ts';

/** The owner's pages (spec fase 8 §2, fase 11): everyone else gets a 404, as if they did not exist. */
export async function requireAdmin(locals: App.Locals): Promise<void> {
	if (!(await isAdmin(db, locals.user?.id, parseAdminAccounts(ADMIN_ACCOUNTS))))
		error(404, 'Not found');
}
