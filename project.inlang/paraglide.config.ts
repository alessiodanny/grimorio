import { defineConfig } from '@inlang/paraglide-js';

/**
 * Letto sia dal plugin Vite sia da `pnpm paraglide`, così il runtime generato è lo stesso.
 *
 * Ogni pagina vive sotto `/it/...` o `/en/...` (anche la lingua base `en` ha il prefisso);
 * i file in `src/routes` non hanno prefisso: `reroute` (src/hooks.ts) lo toglie.
 * La lingua è decisa solo dall'URL. `/api/*`, le sitemap (`/sitemap.xml`, `/sitemap/*`),
 * `/robots.txt` e `/auth/*` (ritorni OAuth) non sono localizzati e restano fuori dal middleware;
 * `/` lo salta `handleParaglide` (src/hooks.server.ts) e lo reindirizza
 * `src/routes/+page.server.ts` secondo Accept-Language.
 */
const host = ':protocol://:domain(.*)::port?';

export default defineConfig({
	strategy: ['url', 'baseLocale'],
	trailingSlash: 'never',
	urlPatterns: [
		{
			pattern: `${host}/:path(.*)?`,
			localized: [
				['it', `${host}/it/:path(.*)?`],
				['en', `${host}/en/:path(.*)?`]
			]
		}
	],
	routeStrategies: [
		{ match: '/api/:path(.*)?', exclude: true },
		{ match: '/sitemap.xml', exclude: true },
		{ match: '/sitemap/:path(.*)?', exclude: true },
		{ match: '/robots.txt', exclude: true },
		// Gli URL di ritorno OAuth sono registrati presso Google e Discord: niente prefisso di lingua.
		{ match: '/auth/:path(.*)?', exclude: true }
	]
});
