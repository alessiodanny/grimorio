import { requireAdmin } from '#lib/server/auth/admin-guard.ts';
import { sql } from '#lib/server/db/index.ts';
import { usageNumbers } from '#lib/server/usage/repo.ts';
import { usage } from '#lib/server/usage/instance.ts';
import type { PageServerLoad } from './$types';

/** «Numeri del sito» (spec fase 11 §4): the owner only; 404 for everyone else. */
export const load: PageServerLoad = async ({ locals, url, setHeaders }) => {
	setHeaders({ 'cache-control': 'private, no-store' });
	await requireAdmin(locals);
	const days = url.searchParams.get('days') === '90' ? 90 : 30;
	// the counts of the last minute too, not only the ones already written
	await usage.flush().catch(() => {});
	const today = new Date().toISOString().slice(0, 10);
	return { chartDays: days, numbers: await usageNumbers(sql, today, days) };
};
