import { localizeHref } from '#lib/paraglide/runtime.js';
import { displayName, displayText, displayType, type CardView } from './card-page.ts';
import { cardPath } from './results.ts';

export interface PageMeta {
	title: string;
	description: string;
	ogImage: string | null;
	/** L'immagine è un'anteprima larga 1200×630 (fase 12): dimensioni e card grande per X. */
	ogImageWide?: boolean;
	/** URL assoluto di questa pagina nella lingua corrente. */
	url: string;
	/** La stessa pagina in ciascuna lingua del sito, con URL assoluti. */
	alternates: { it: string; en: string };
}

export type CardMeta = PageMeta;

/** Immagine di condivisione del sito (`static/og.png`, 1200×630) per le pagine senza una carta. */
export const siteImage = (origin: string): string => `${origin}/og.png`;

/**
 * Metadati SEO di una pagina senza carta (home, espansioni, guida): l'immagine è quella del sito. `path` è il percorso non
 * localizzato (`/`, `/sets`, `/sets/tle?page=2`); `origin` come in `cardMeta`.
 */
export function pageMeta(
	path: string,
	locale: 'it' | 'en',
	origin: string,
	text: { title: string; description: string }
): PageMeta {
	const alternates = {
		it: `${origin}${localizeHref(path, { locale: 'it' })}`,
		en: `${origin}${localizeHref(path, { locale: 'en' })}`
	};
	return { ...text, ogImage: siteImage(origin), url: alternates[locale], alternates };
}

const TEXT_LENGTH = 150;

/**
 * Metadati SEO della pagina carta. `origin` è l'indirizzo assoluto del sito senza `/` finale
 * (`PUBLIC_SITE_URL`, altrimenti l'origine della richiesta). `locale` è la lingua dell'interfaccia:
 * decide `url`, mentre il testo segue la lingua della stampa.
 */
export function cardMeta(detail: CardView, locale: 'it' | 'en', origin: string): CardMeta {
	const text = displayText(detail).replace(/\s+/g, ' ').trim();
	const excerpt = text.length > TEXT_LENGTH ? `${text.slice(0, TEXT_LENGTH).trimEnd()}…` : text;
	const path = cardPath(detail.printing);
	const alternates = {
		it: `${origin}${localizeHref(path, { locale: 'it' })}`,
		en: `${origin}${localizeHref(path, { locale: 'en' })}`
	};
	return {
		title: `${displayName(detail)} — Tapped`,
		description: excerpt ? `${displayType(detail)} — ${excerpt}` : displayType(detail),
		ogImage: detail.printing.image?.normal ?? siteImage(origin),
		url: alternates[locale],
		alternates
	};
}
