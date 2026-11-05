import { fail, redirect } from '@sveltejs/kit';
import { requireUser } from '#lib/server/auth/guard.ts';
import { localeOfPath } from '#lib/server/auth/next.ts';
import { clearCollection, listItems } from '#lib/server/collection/repo.ts';
import { db, sql } from '#lib/server/db/index.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import { collectionPage } from '#lib/server/pages/collection.ts';
import { collectionValue } from '#lib/server/pages/collection-value.ts';
import type { Actions, PageServerLoad } from './$types';

/** The collection (spec fase 4 §7.1): totals, value over time, filter with the query syntax, list or images. */
export const load: PageServerLoad = async ({ locals, url, setHeaders }) => {
	const user = requireUser(locals, url);
	const index = getIndex();
	if (!index) {
		setHeaders({ 'cache-control': 'no-store' });
		return { loading: true as const };
	}
	const items = await listItems(db, user.id);
	return {
		loading: false as const,
		...collectionPage(index, items, url.searchParams),
		// the value over time (fase 10 §5), drawn by the server like the card page chart
		// a failure here costs the chart, never the collection
		value: await collectionValue(sql, index, user.id, items).catch((err: unknown) => {
			console.error('[collection] value over time failed:', err);
			return null;
		})
	};
};

export const actions: Actions = {
	/** "Empty the collection", with a confirmation. */
	clear: async ({ locals, url, request }) => {
		const user = requireUser(locals, url);
		if ((await request.formData()).get('confirm') !== 'yes')
			return fail(400, { clear: 'confirm' as const });
		await clearCollection(db, user.id);
		redirect(303, `/${localeOfPath(url.pathname) ?? 'en'}/collection`);
	}
};
