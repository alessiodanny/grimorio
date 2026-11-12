import { localizeHref } from '#lib/paraglide/runtime.js';
import { cardPath } from '#lib/ui/results.ts';
import type { SearchIndex } from '../index/build.ts';

const LOCALES = ['it', 'en'] as const;
type Locale = (typeof LOCALES)[number];

/** URL per file di carte: sotto il tetto di 50.000 per sitemap. */
export const SITEMAP_MAX_URLS = 40_000;
/** Carte per file: ognuna vale un URL per lingua. */
export const SITEMAP_CHUNK_SIZE = SITEMAP_MAX_URLS / LOCALES.length;

const XML_HEADER = '<?xml version="1.0" encoding="UTF-8"?>\n';
const escapeXml = (text: string) =>
	text
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&apos;');

/**
 * Percorsi (senza lingua) della pagina carta di ogni carta visibile: la stampa preferita, come la mostra
 * la ricerca. Restano fuori gli extra (token, emblemi...) e le carte la cui stampa preferita è nascosta.
 */
function cardPaths(index: SearchIndex): string[] {
	const paths: string[] = [];
	for (const card of index.cards) {
		const printing = card.printings[card.preferred];
		if (card.isExtra || !printing || printing.hidden) continue;
		paths.push(cardPath(printing));
	}
	return paths;
}

/** Prefisso di ciascuna lingua (`/it`, `/en`), letto una volta dal runtime: `localizeHref` per 80.000 URL costerebbe secondi. */
const PREFIX: Record<Locale, string> = {
	it: localizeHref('/', { locale: 'it' }),
	en: localizeHref('/', { locale: 'en' })
};

/**
 * Un `<url>` per lingua, ciascuno con i link `hreflang` a tutte le lingue (e `x-default` = inglese);
 * `lastmod` (data ISO) solo dove la conosciamo (i deck).
 */
function urlEntries(origin: string, path: string, lastmod?: string): string {
	const href = (locale: Locale) => `${origin}${PREFIX[locale]}${path}`;
	const alternates = [
		...LOCALES.map(
			(locale) =>
				`<xhtml:link rel="alternate" hreflang="${locale}" href="${escapeXml(href(locale))}"/>`
		),
		`<xhtml:link rel="alternate" hreflang="x-default" href="${escapeXml(href('en'))}"/>`
	].join('');
	const modified = lastmod ? `<lastmod>${lastmod}</lastmod>` : '';
	return LOCALES.map(
		(locale) => `<url><loc>${escapeXml(href(locale))}</loc>${modified}${alternates}</url>`
	).join('\n');
}

function urlset(entries: string): string {
	return (
		XML_HEADER +
		'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n' +
		entries +
		'\n</urlset>\n'
	);
}

/** Quanti file di carte servono per `index` (almeno uno, anche vuoto). */
export function cardChunkCount(index: SearchIndex, chunkSize: number = SITEMAP_CHUNK_SIZE): number {
	return Math.max(1, Math.ceil(cardPaths(index).length / chunkSize));
}

/** `/sitemap.xml`: l'indice dei file di carte, di quello delle espansioni e, se ce ne sono, dei deck pubblici. */
export function renderSitemapIndex(
	origin: string,
	index: SearchIndex,
	chunkSize: number = SITEMAP_CHUNK_SIZE,
	hasDecks = false
): string {
	const files = [
		...Array.from({ length: cardChunkCount(index, chunkSize) }, (_, n) => `cards-${n}.xml`),
		'sets.xml',
		...(hasDecks ? ['decks.xml'] : [])
	];
	const entries = files
		.map((file) => `<sitemap><loc>${escapeXml(`${origin}/sitemap/${file}`)}</loc></sitemap>`)
		.join('\n');
	return (
		XML_HEADER +
		'<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
		entries +
		'\n</sitemapindex>\n'
	);
}

/** Il file `cards-<n>.xml`; `null` se `n` è fuori dall'intervallo. */
export function renderCardsSitemap(
	origin: string,
	index: SearchIndex,
	n: number,
	chunkSize: number = SITEMAP_CHUNK_SIZE
): string | null {
	if (!Number.isInteger(n) || n < 0 || n >= cardChunkCount(index, chunkSize)) return null;
	const paths = cardPaths(index).slice(n * chunkSize, (n + 1) * chunkSize);
	return urlset(paths.map((path) => urlEntries(origin, path)).join('\n'));
}

/** `sets.xml`: l'elenco delle espansioni e una pagina per ciascun codice. */
export function renderSetsSitemap(origin: string, codes: readonly string[]): string {
	const paths = ['/sets', ...codes.map((code) => `/sets/${encodeURIComponent(code)}`)];
	return urlset(paths.map((path) => urlEntries(origin, path)).join('\n'));
}

/** Deck pubblici per `decks.xml` (fase 4 §6.6): uno solo file, al massimo `SITEMAP_CHUNK_SIZE`. */
export const DECKS_SITEMAP_MAX = SITEMAP_CHUNK_SIZE;

/**
 * `decks.xml`: la pagina dei deck della community (fase 12), poi i deck pubblici, i più recenti per
 * primi, con la data dell'ultima modifica.
 */
export function renderDecksSitemap(
	origin: string,
	decks: ReadonlyArray<{ id: string; slug: string; updatedAt: Date }>
): string {
	return urlset(
		[
			urlEntries(origin, '/community', decks[0]?.updatedAt.toISOString().slice(0, 10)),
			...decks.map((d) =>
				urlEntries(
					origin,
					`/deck/${d.id}/${encodeURIComponent(d.slug)}`,
					d.updatedAt.toISOString().slice(0, 10)
				)
			)
		].join('\n')
	);
}

const CACHE_CONTROL = 'public, max-age=86400';

/** Risposta XML di una sitemap, cacheabile per un giorno. */
export const xmlResponse = (body: string): Response =>
	new Response(body, {
		headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': CACHE_CONTROL }
	});

/** Indice ancora in caricamento: 503, e nessuna cache conserva la risposta. */
export const loadingResponse = (): Response =>
	new Response('Dati in caricamento', {
		status: 503,
		headers: {
			'content-type': 'text/plain; charset=utf-8',
			'cache-control': 'no-store',
			'retry-after': '30'
		}
	});
