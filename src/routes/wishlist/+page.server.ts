import { fail } from '@sveltejs/kit';
import { requireUser } from '#lib/server/auth/guard.ts';
import { db } from '#lib/server/db/index.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import { wishlistPage } from '#lib/server/pages/wishlist.ts';
import { listWishlist, removeWish, updateThresholds } from '#lib/server/wishlist/repo.ts';
import { WISHLIST_LIMITS } from '#lib/wishlist/limits.ts';
import { parseEuroCents, parsePercent } from '#lib/wishlist/rules.ts';
import type { Actions, PageServerLoad } from './$types';

/** The wishlist (spec fase 10 §8): one's own only, never cached. */
export const load: PageServerLoad = async ({ locals, url, setHeaders }) => {
	const user = requireUser(locals, url);
	setHeaders({ 'cache-control': 'private, no-store' });
	const index = getIndex();
	if (!index) return { loading: true as const };
	const items = wishlistPage(index, await listWishlist(db, user.id));
	return {
		loading: false as const,
		items,
		triggeredCount: items.filter((i) => i.triggered).length,
		limit: WISHLIST_LIMITS.items
	};
};

const idOf = (form: FormData) => {
	const id = String(form.get('id') ?? '');
	return /^\d{1,9}$/.test(id) ? Number(id) : null;
};

export const actions: Actions = {
	/** New thresholds for a row; a row of somebody else changes nothing. */
	save: async ({ locals, url, request }) => {
		const user = requireUser(locals, url);
		const form = await request.formData();
		const id = idOf(form);
		const belowCents = parseEuroCents(String(form.get('below') ?? ''));
		const dropPercent = parsePercent(String(form.get('drop') ?? ''));
		if (id === null || belowCents === 'invalid' || dropPercent === 'invalid')
			return fail(400, { id, invalid: true as const });
		await updateThresholds(db, user.id, id, { belowCents, dropPercent });
		return { saved: id };
	},
	remove: async ({ locals, url, request }) => {
		const user = requireUser(locals, url);
		const id = idOf(await request.formData());
		if (id !== null) await removeWish(db, user.id, id);
		return { removed: id };
	}
};
