import { error } from '@sveltejs/kit';
import { db } from '#lib/server/db/index.ts';
import { DECK_ID_RE } from '#lib/server/deck/ids.ts';
import { getDeckForViewer } from '#lib/server/deck/repo.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import { trialPage } from '#lib/server/pages/deck-trial.ts';
import type { PageServerLoad } from './$types';

/**
 * The trial hand and the statistics of a deck (spec fase 10 §6): for anyone who can see the deck.
 * The stars change with the deck, so the page is never cached.
 */
export const load: PageServerLoad = async ({ params, locals, setHeaders }) => {
	if (!DECK_ID_RE.test(params.id)) error(404, 'Not found');
	setHeaders({ 'cache-control': 'private, no-store' });
	const view = await getDeckForViewer(db, params.id, locals.user?.id ?? null);
	if (!view) error(404, 'Not found');
	const index = getIndex();
	if (!index) return { loading: true as const, name: view.deck.name };
	return { loading: false as const, ...trialPage(index, view), signedIn: !!locals.user };
};
