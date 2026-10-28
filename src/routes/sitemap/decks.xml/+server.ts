import { PUBLIC_SITE_URL } from '$app/env/public';
import { db } from '#lib/server/db/index.ts';
import { deckSlug } from '#lib/server/deck/ids.ts';
import { publicDecks } from '#lib/server/deck/repo.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import {
	DECKS_SITEMAP_MAX,
	loadingResponse,
	renderDecksSitemap,
	xmlResponse
} from '#lib/server/pages/sitemap.ts';
import type { RequestHandler } from './$types';

/** I deck pubblici (fase 4 §6.6), in entrambe le lingue; un deck reso privato esce al prossimo rinnovo. */
export const GET: RequestHandler = async ({ url }) => {
	if (!getIndex()) return loadingResponse();
	// uno in più per sapere se il file non basta più
	const decks = await publicDecks(db, DECKS_SITEMAP_MAX + 1);
	if (decks.length > DECKS_SITEMAP_MAX)
		console.error(
			`[sitemap] più di ${DECKS_SITEMAP_MAX} deck pubblici: decks.xml ne elenca solo i più recenti`
		);
	return xmlResponse(
		renderDecksSitemap(
			PUBLIC_SITE_URL ?? url.origin,
			decks.slice(0, DECKS_SITEMAP_MAX).map((d) => ({ ...d, slug: deckSlug(d.name) }))
		)
	);
};
