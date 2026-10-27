import { error } from '@sveltejs/kit';
import { PUBLIC_SITE_URL } from '$app/env/public';
import { getIndex } from '#lib/server/index/holder.ts';
import { loadingResponse, renderCardsSitemap, xmlResponse } from '#lib/server/pages/sitemap.ts';
import type { RequestHandler } from './$types';

/** `/sitemap/cards-<n>.xml`: le carte (stampa preferita) del blocco `n`, in `/it` e `/en`. Un blocco inesistente è un 404. */
export const GET: RequestHandler = ({ params, url }) => {
	const match = /^cards-(\d{1,6})\.xml$/.exec(params.chunk);
	if (!match) error(404, 'Not found');
	const index = getIndex();
	if (!index) return loadingResponse();
	const xml = renderCardsSitemap(PUBLIC_SITE_URL ?? url.origin, index, Number(match[1]));
	if (xml === null) error(404, 'Not found');
	return xmlResponse(xml);
};
