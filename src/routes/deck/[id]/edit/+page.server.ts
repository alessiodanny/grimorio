import { error } from '@sveltejs/kit';
import { FORMATS } from '#lib/deck/formats.ts';
import { requireUser } from '#lib/server/auth/guard.ts';
import { db } from '#lib/server/db/index.ts';
import { deckEntries } from '#lib/server/deck/entries.ts';
import { ownedCounts } from '#lib/server/collection/repo.ts';
import { DECK_ID_RE, deckSlug } from '#lib/server/deck/ids.ts';
import { affiliateParams } from '#lib/server/prices/affiliate.ts';
import { getDeckForViewer } from '#lib/server/deck/repo.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import type { PageServerLoad } from './$types';

/** The deck editor (spec fase 4 §6.2): its owner only; anyone else gets a 404. */
export const load: PageServerLoad = async ({ params, locals, url, setHeaders }) => {
	const user = requireUser(locals, url);
	if (!DECK_ID_RE.test(params.id)) error(404, 'Not found');
	const view = await getDeckForViewer(db, params.id, user.id);
	if (!view || !view.isOwner) error(404, 'Not found');
	const { deck } = view;
	const index = getIndex();
	if (!index) {
		setHeaders({ 'cache-control': 'no-store' });
		return { loading: true as const, name: deck.name };
	}
	return {
		loading: false as const,
		id: deck.id,
		slug: deckSlug(deck.name),
		fields: {
			name: deck.name,
			format: deck.format,
			description: deck.description,
			visibility: deck.visibility,
			tags: deck.tags
		},
		rows: deckEntries(index, view.cards),
		formats: FORMATS,
		owned: Object.fromEntries(
			await ownedCounts(db, user.id, [...new Set(view.cards.map((c) => c.oracleId))])
		),
		affiliate: affiliateParams()
	};
};
