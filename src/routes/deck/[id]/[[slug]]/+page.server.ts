import { error, fail, redirect } from '@sveltejs/kit';
import * as m from '#lib/paraglide/messages.js';
import { requireUser } from '#lib/server/auth/guard.ts';
import { localeOfPath } from '#lib/server/auth/next.ts';
import { db } from '#lib/server/db/index.ts';
import { DECK_ID_RE, deckSlug } from '#lib/server/deck/ids.ts';
import { DECK_LIMITS } from '#lib/server/deck/limits.ts';
import { copyDeck, getDeckForViewer } from '#lib/server/deck/repo.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import { deckPage } from '#lib/server/pages/decks.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * A deck (spec fase 4 §6.4, §6.6): its owner's, or anyone's when public. Someone else's private deck is a
 * 404, like a deck that does not exist. A missing or old slug redirects to the right one.
 */
export const load: PageServerLoad = async ({ params, locals, url, setHeaders }) => {
	if (!DECK_ID_RE.test(params.id)) error(404, 'Not found');
	const view = await getDeckForViewer(db, params.id, locals.user?.id ?? null);
	if (!view) error(404, 'Not found');
	const slug = deckSlug(view.deck.name);
	if (params.slug !== slug) {
		const locale = localeOfPath(url.pathname) ?? 'en';
		redirect(301, `/${locale}/deck/${view.deck.id}/${slug}${url.search}`);
	}
	const index = getIndex();
	if (!index) {
		setHeaders({ 'cache-control': 'no-store' });
		return { loading: true as const, name: view.deck.name };
	}
	return { loading: false as const, ...deckPage(index, view), signedIn: !!locals.user };
};

export const actions: Actions = {
	/** "Copy to my decks": a private copy, opened right away. */
	copy: async ({ params, locals, url }) => {
		const user = requireUser(locals, url);
		const locale = localeOfPath(url.pathname) ?? 'en';
		const source = await getDeckForViewer(db, params.id, user.id);
		if (!source) error(404, 'Not found');
		const copy = await copyDeck(
			db,
			user.id,
			params.id,
			m.deck_copy_name({ name: source.deck.name }, { locale })
		);
		if (copy === 'limit') return fail(422, { limit: true, max: DECK_LIMITS.decksPerUser });
		if (!copy) error(404, 'Not found');
		redirect(303, `/${locale}/deck/${copy.id}/${deckSlug(copy.name)}`);
	}
};
