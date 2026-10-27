import type { CardPageDetail } from '#lib/server/pages/card.ts';
import { localizeHref } from '#lib/paraglide/runtime.js';
import { displayName, displayText, displayType } from './card-page.ts';
import { cardPath } from './results.ts';

export interface CardMeta {
	title: string;
	description: string;
	ogImage: string | null;
	/** URL assoluto di questa pagina nella lingua corrente. */
	url: string;
	/** La stessa stampa in ciascuna lingua del sito, con URL assoluti. */
	alternates: { it: string; en: string };
}

const TEXT_LENGTH = 150;

/**
 * Metadati SEO della pagina carta. `origin` è l'indirizzo assoluto del sito senza `/` finale
 * (`PUBLIC_SITE_URL`, altrimenti l'origine della richiesta). `locale` è la lingua dell'interfaccia:
 * decide `url`, mentre il testo segue la lingua della stampa.
 */
export function cardMeta(detail: CardPageDetail, locale: 'it' | 'en', origin: string): CardMeta {
	const text = displayText(detail).replace(/\s+/g, ' ').trim();
	const excerpt = text.length > TEXT_LENGTH ? `${text.slice(0, TEXT_LENGTH).trimEnd()}…` : text;
	const path = cardPath(detail.printing);
	const alternates = {
		it: `${origin}${localizeHref(path, { locale: 'it' })}`,
		en: `${origin}${localizeHref(path, { locale: 'en' })}`
	};
	return {
		title: `${displayName(detail)} — Grimorio`,
		description: excerpt ? `${displayType(detail)} — ${excerpt}` : displayType(detail),
		ogImage: detail.printing.image?.normal ?? null,
		url: alternates[locale],
		alternates
	};
}
