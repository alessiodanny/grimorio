/** Deck ids and URL slugs (spec fase 4 §5.1, §6.1). */

const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
export const DECK_ID_RE = /^[0-9A-Za-z]{10}$/;

/** 10 random base62 characters (about 59 bits): unguessable enough for a private link. */
export function newDeckId(): string {
	let id = '';
	while (id.length < 10) {
		for (const byte of crypto.getRandomValues(new Uint8Array(16))) {
			// 248 = 4 × 62: rejecting the bytes above keeps every character equally likely
			if (byte < 248 && id.length < 10) id += BASE62[byte % 62];
		}
	}
	return id;
}

const SLUG_MAX = 60;

/** Segments of the deck routes next to the slug: `/deck/<id>/edit`, `/deck/<id>/prova`, …. */
const RESERVED = new Set(['edit', 'export', 'budget', 'prova']);

/** The deck name as a URL segment: ASCII, lowercase, dashes; never one of the other deck routes. */
export function deckSlug(name: string): string {
	const slug = name
		.normalize('NFKD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, SLUG_MAX)
		.replace(/-+$/, '');
	return slug === '' || RESERVED.has(slug) ? 'deck' : slug;
}
