import { PUBLIC_SITE_URL } from '$app/env/public';
import { getIndex } from '#lib/server/index/holder.ts';
import { loadingResponse, renderSitemapIndex, xmlResponse } from '#lib/server/pages/sitemap.ts';
import type { RequestHandler } from './$types';

/** Indice delle sitemap (carte a blocchi e espansioni): ogni file ha al massimo 40.000 URL. */
export const GET: RequestHandler = ({ url }) => {
	const index = getIndex();
	if (!index) return loadingResponse();
	return xmlResponse(renderSitemapIndex(PUBLIC_SITE_URL ?? url.origin, index));
};
