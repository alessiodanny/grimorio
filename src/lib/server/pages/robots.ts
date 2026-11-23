import { localizeHref } from '#lib/paraglide/runtime.js';

/**
 * robots.txt: tutto aperto tranne le pagine dei risultati (ognuna è una ricerca completa lato server;
 * carte ed espansioni le elenca già la sitemap) e la pagina delle proposte (fase 8: il link del footer
 * porta la pagina di provenienza, quindi ogni pagina del sito ne creava un indirizzo nuovo), più
 * l'indirizzo assoluto della sitemap.
 */
export function renderRobotsTxt(origin: string): string {
	const closed = ['/search', '/feedback'].flatMap((path) =>
		(['it', 'en'] as const).map((locale) => localizeHref(path, { locale }))
	);
	return [
		'User-agent: *',
		...closed.map((path) => `Disallow: ${path}`),
		'',
		`Sitemap: ${origin}/sitemap.xml`,
		''
	].join('\n');
}
