import { PUBLIC_SITE_URL } from '$app/env/public';
import { db } from '#lib/server/db/index.ts';
import { publicDecks } from '#lib/server/deck/repo.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import {
	loadingResponse,
	renderSitemapIndex,
	SITEMAP_CHUNK_SIZE,
	xmlResponse
} from '#lib/server/pages/sitemap.ts';
import type { RequestHandler } from './$types';

/**
 * Indice delle sitemap (carte a blocchi, espansioni e, se ce ne sono, deck pubblici): ogni file ha al
 * massimo 40.000 URL.
 */
export const GET: RequestHandler = async ({ url }) => {
	const index = getIndex();
	if (!index) return loadingResponse();
	const hasDecks = (await publicDecks(db, 1)).length > 0;
	return xmlResponse(
		renderSitemapIndex(PUBLIC_SITE_URL ?? url.origin, index, SITEMAP_CHUNK_SIZE, hasDecks)
	);
};
