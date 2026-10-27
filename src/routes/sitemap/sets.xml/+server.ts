import { PUBLIC_SITE_URL } from '$app/env/public';
import { db } from '#lib/server/db/index.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import { listSetCodes } from '#lib/server/pages/sets.ts';
import { loadingResponse, renderSetsSitemap, xmlResponse } from '#lib/server/pages/sitemap.ts';
import type { RequestHandler } from './$types';

/** L'elenco delle espansioni e ogni espansione, in entrambe le lingue. */
export const GET: RequestHandler = async ({ url }) => {
	// Come le altre sitemap: finché l'indice non c'è il sito non è pronto.
	if (!getIndex()) return loadingResponse();
	return xmlResponse(renderSetsSitemap(PUBLIC_SITE_URL ?? url.origin, await listSetCodes(db)));
};
