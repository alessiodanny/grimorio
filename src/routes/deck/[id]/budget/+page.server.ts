import { error, fail, redirect } from '@sveltejs/kit';
import { FORMATS } from '#lib/deck/formats.ts';
import * as m from '#lib/paraglide/messages.js';
import { requireUser } from '#lib/server/auth/guard.ts';
import { localeOfPath } from '#lib/server/auth/next.ts';
import { budgetView, readBudgetParams, saveBudgetDeck } from '#lib/server/budget/run.ts';
import { db } from '#lib/server/db/index.ts';
import { DECK_ID_RE, deckSlug } from '#lib/server/deck/ids.ts';
import { DECK_LIMITS } from '#lib/server/deck/limits.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * The budget version of a deck (spec fase 6 §7): for anyone who can see the deck. The owner's
 * collection is part of the page, so it is never cached.
 */
export const load: PageServerLoad = async ({ params, locals, url, setHeaders }) => {
	if (!DECK_ID_RE.test(params.id)) error(404, 'Not found');
	setHeaders({ 'cache-control': 'private, no-store' });
	const index = getIndex();
	if (!index) return { loading: true as const };
	const view = await budgetView(
		db,
		index,
		params.id,
		locals.user?.id ?? null,
		readBudgetParams(url.searchParams)
	);
	if (!view) error(404, 'Not found');
	return { loading: false as const, view, signedIn: !!locals.user, formats: FORMATS };
};

const SWAP = 'swap:';

export const actions: Actions = {
	/** «Save as a new deck» (§8): the chosen alternatives, checked again here. */
	save: async ({ params, locals, url, request }) => {
		const user = requireUser(locals, url);
		if (!DECK_ID_RE.test(params.id)) error(404, 'Not found');
		const index = getIndex();
		if (!index) return fail(503, { error: 'loading' as const });
		const form = await request.formData();
		const format = form.get('format');
		const swaps = new Map<string, string>();
		for (const [key, value] of form) {
			if (key.startsWith(SWAP) && typeof value === 'string' && value !== 'keep')
				swaps.set(key.slice(SWAP.length), value);
		}
		const locale = localeOfPath(url.pathname) ?? 'en';
		const outcome = await saveBudgetDeck(
			db,
			index,
			params.id,
			user.id,
			typeof format === 'string' && FORMATS.includes(format) ? format : null,
			swaps,
			(name) => m.budget_deck_name({ name }, { locale })
		);
		if (outcome.status === 'ok')
			redirect(303, `/${locale}/deck/${outcome.deck.id}/${deckSlug(outcome.deck.name)}`);
		if (outcome.status === 'not-found') error(404, 'Not found');
		if (outcome.status === 'limit')
			return fail(422, { error: 'limit' as const, max: DECK_LIMITS.decksPerUser });
		if (outcome.status === 'illegal')
			return fail(422, { error: 'illegal' as const, problems: outcome.problems });
		return fail(400, { error: 'invalid' as const });
	}
};
