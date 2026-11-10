import { listNotifications, markAllRead } from '#lib/server/alerts/repo.ts';
import { requireUser } from '#lib/server/auth/guard.ts';
import { db } from '#lib/server/db/index.ts';
import type { PageServerLoad } from './$types';

/**
 * The alert centre (spec fase 10 §7.1): the newest first, each with its link. Opening the page marks
 * them read; the page still shows which were new.
 */
export const load: PageServerLoad = async ({ locals, url, setHeaders }) => {
	const user = requireUser(locals, url);
	setHeaders({ 'cache-control': 'private, no-store' });
	const rows = await listNotifications(db, user.id);
	await markAllRead(db, user.id);
	return {
		alerts: rows.map((n) => ({
			id: n.id,
			payload: n.payload,
			createdAt: n.createdAt.toISOString(),
			unread: n.readAt === null
		})),
		// the bell of this page: everything is read now
		unreadAlerts: 0
	};
};
