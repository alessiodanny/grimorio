import { FORMATS } from '#lib/deck/formats.ts';
import { DECK_TAGS } from '#lib/deck/tags.ts';
import { db } from '#lib/server/db/index.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import { communityDecks, readCommunityFilters } from '#lib/server/pages/community.ts';
import type { PageServerLoad } from './$types';

/** «Deck della community» (spec fase 12 §4): public, indexable, filters in the address. */
export const load: PageServerLoad = async ({ url, setHeaders }) => {
	const filters = readCommunityFilters(url.searchParams);
	const index = getIndex();
	if (!index) {
		setHeaders({ 'cache-control': 'no-store' });
		return { loading: true as const, filters, formats: FORMATS, tags: DECK_TAGS };
	}
	return {
		loading: false as const,
		filters,
		formats: FORMATS,
		tags: DECK_TAGS,
		...(await communityDecks(db, index, filters))
	};
};
