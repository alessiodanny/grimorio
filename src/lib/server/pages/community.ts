/**
 * «Deck della community» (spec fase 12 §4): the public decks with at least one card in the main
 * deck, filtered by format and tag in SQL, by colours and price with the index, 24 per page.
 */
import { FORMATS } from '#lib/deck/formats.ts';
import { deckStats } from '#lib/deck/stats.ts';
import { isDeckTag, type DeckTag } from '#lib/deck/tags.ts';
import type { Db } from '../db/client.ts';
import { deckEntries } from '../deck/entries.ts';
import { deckSlug } from '../deck/ids.ts';
import { publicDecksWithCards } from '../deck/repo.ts';
import type { SearchIndex } from '../index/build.ts';
import { coverOf } from './decks.ts';

export const COMMUNITY = {
	perPage: 24,
	/** The most recent public decks considered by a request: colours and price need the index. */
	scan: 2000
} as const;

export interface CommunityFilters {
	format: string | null;
	tag: DeckTag | null;
	/** Colours the identity must contain, letters in WUBRG order. */
	colors: string;
	/** Euro. */
	maxPrice: number | null;
	sort: 'recent' | 'cheap';
	page: number;
}

const WUBRG = 'WUBRG';

/** The query of the page; anything unknown is ignored. */
export function readCommunityFilters(query: URLSearchParams): CommunityFilters {
	const format = query.get('format');
	const tag = query.get('tag');
	const picked = new Set(query.getAll('c').map((c) => c.toUpperCase()));
	const price = Number((query.get('max') ?? '').replace(',', '.'));
	const page = Number(query.get('page'));
	return {
		format: format && FORMATS.includes(format) ? format : null,
		tag: isDeckTag(tag) ? tag : null,
		colors: [...WUBRG].filter((c) => picked.has(c)).join(''),
		maxPrice: query.get('max')?.trim() && Number.isFinite(price) && price > 0 ? price : null,
		sort: query.get('sort') === 'cheap' ? 'cheap' : 'recent',
		page: Number.isSafeInteger(page) && page >= 1 ? page : 1
	};
}

export interface CommunityDeck {
	id: string;
	slug: string;
	name: string;
	author: string;
	format: string | null;
	tags: DeckTag[];
	identity: string;
	/** Main deck and commander. */
	count: number;
	/** Cardmarket total in euro, as on the deck page. */
	price: number;
	updatedAt: string;
	/** `art_crop` of the cover card. */
	cover: string | null;
}

export async function communityDecks(
	db: Db,
	index: SearchIndex,
	filters: CommunityFilters,
	perPage: number = COMMUNITY.perPage
): Promise<{ items: CommunityDeck[]; total: number; pages: number }> {
	const rows = await publicDecksWithCards(db, filters, COMMUNITY.scan);
	const all = rows
		.map(({ deck, author, cards }): CommunityDeck => {
			const entries = deckEntries(index, cards);
			const stats = deckStats(entries);
			return {
				id: deck.id,
				slug: deckSlug(deck.name),
				name: deck.name,
				author,
				format: deck.format,
				tags: deck.tags,
				identity: stats.identity,
				count: stats.counts.main + stats.counts.commander,
				price: stats.price.cm,
				updatedAt: deck.updatedAt.toISOString(),
				cover: coverOf(deck, entries)
			};
		})
		.filter(
			(d) =>
				d.count > 0 &&
				[...filters.colors].every((c) => d.identity.includes(c)) &&
				(filters.maxPrice === null || d.price <= filters.maxPrice)
		);
	if (filters.sort === 'cheap') all.sort((a, b) => a.price - b.price || a.id.localeCompare(b.id));
	const pages = Math.max(1, Math.ceil(all.length / perPage));
	const start = (Math.min(filters.page, pages) - 1) * perPage;
	return { items: all.slice(start, start + perPage), total: all.length, pages };
}
