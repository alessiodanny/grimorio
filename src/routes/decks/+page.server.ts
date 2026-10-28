import { fail, redirect } from '@sveltejs/kit';
import * as m from '#lib/paraglide/messages.js';
import { requireUser } from '#lib/server/auth/guard.ts';
import { localeOfPath } from '#lib/server/auth/next.ts';
import { db } from '#lib/server/db/index.ts';
import { deckSlug } from '#lib/server/deck/ids.ts';
import { DECK_LIMITS } from '#lib/server/deck/limits.ts';
import { createDeck, listDecks } from '#lib/server/deck/repo.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import { deckSummary } from '#lib/server/pages/decks.ts';
import type { Actions, PageServerLoad } from './$types';

/** "My decks" (spec fase 4 §6.1): with legality and price once the cards are loaded. */
export const load: PageServerLoad = async ({ locals, url }) => {
	const user = requireUser(locals, url);
	const index = getIndex();
	const decks = (await listDecks(db, user.id)).map(({ deck, cards }) =>
		deckSummary(index, deck, cards)
	);
	return { decks, loading: !index, max: DECK_LIMITS.decksPerUser };
};

export const actions: Actions = {
	/** New empty deck, then straight to it. */
	create: async ({ locals, url }) => {
		const user = requireUser(locals, url);
		const locale = localeOfPath(url.pathname) ?? 'en';
		const deck = await createDeck(db, user.id, { name: m.decks_default_name({}, { locale }) });
		if (deck === 'limit') return fail(422, { limit: true });
		redirect(303, `/${locale}/deck/${deck.id}/${deckSlug(deck.name)}`);
	}
};
