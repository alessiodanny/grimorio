import { deLocalizeUrl } from '#lib/paraglide/runtime.js';

/** `true` se `pathname` (anche con %xx) è sotto `/api/`. SvelteKit decodifica prima di scegliere la route. */
function isApiPath(pathname: string): boolean {
	try {
		return decodeURIComponent(pathname).startsWith('/api/');
	} catch {
		return true; // sequenza % non valida: nel dubbio, trattala come API
	}
}

/**
 * `true` se la richiesta può finire su una route API: il percorso grezzo o quello senza
 * prefisso di lingua, decodificati, iniziano per `/api/`. Rete di sicurezza per il rate limit,
 * che decide in primo luogo su `event.route.id`.
 */
export function isApiRequest(url: URL): boolean {
	return isApiPath(url.pathname) || isApiPath(deLocalizeUrl(url).pathname);
}

/**
 * Percorso con cui SvelteKit sceglie la route (`reroute`): toglie il prefisso `/it` o `/en`,
 * ma l'API vive solo su `/api/*` (anche scritto `/%61pi/*`), quindi `/it/api/*`, `/en/api/*`
 * e le varianti codificate restano invariati (404).
 */
export function routePath(url: URL): string {
	const path = deLocalizeUrl(url).pathname;
	return isApiPath(path) && !isApiPath(url.pathname) ? url.pathname : path;
}
