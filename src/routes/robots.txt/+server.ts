import { PUBLIC_SITE_URL } from '$app/env/public';
import { renderRobotsTxt } from '#lib/server/pages/robots.ts';
import type { RequestHandler } from './$types';

/** Generato (non in `static/`) per scrivere l'URL della sitemap con `PUBLIC_SITE_URL`; fuori da Paraglide come le sitemap. */
export const GET: RequestHandler = ({ url }) =>
	new Response(renderRobotsTxt(PUBLIC_SITE_URL ?? url.origin), {
		headers: {
			'content-type': 'text/plain; charset=utf-8',
			'cache-control': 'public, max-age=86400'
		}
	});
