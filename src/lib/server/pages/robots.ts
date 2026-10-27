import { localizeHref } from '#lib/paraglide/runtime.js';

/**
 * robots.txt: tutto aperto tranne le pagine dei risultati (ognuna è una ricerca completa lato server;
 * carte ed espansioni le elenca già la sitemap), più l'indirizzo assoluto della sitemap.
 */
export function renderRobotsTxt(origin: string): string {
	const search = (['it', 'en'] as const).map((locale) => localizeHref('/search', { locale }));
	return [
		'User-agent: *',
		...search.map((path) => `Disallow: ${path}`),
		'',
		`Sitemap: ${origin}/sitemap.xml`,
		''
	].join('\n');
}
