import { deLocalizeUrl } from '#lib/paraglide/runtime.js';

const isApi = (pathname: string) => pathname.startsWith('/api/');

/**
 * `true` se la richiesta tocca l'API: il percorso grezzo o quello senza prefisso di lingua
 * inizia per `/api/`. Usato dal rate limit, che così non dipende da come si instrada.
 */
export function isApiRequest(url: URL): boolean {
	return isApi(url.pathname) || isApi(deLocalizeUrl(url).pathname);
}

/**
 * Percorso con cui SvelteKit sceglie la route (`reroute`): toglie il prefisso `/it` o `/en`,
 * ma l'API vive solo su `/api/*`, quindi `/it/api/*` e `/en/api/*` restano invariati (404).
 */
export function routePath(url: URL): string {
	const path = deLocalizeUrl(url).pathname;
	return isApi(path) && !isApi(url.pathname) ? url.pathname : path;
}
