/** Data of the deck pages (spec fase 4 §6.1, §6.4, §6.6). */
import { checkLegality } from '#lib/deck/legality.ts';
import { deckStats } from '#lib/deck/stats.ts';
import type { DeckCardRow } from '../db/schema.ts';
import { deckEntries, type DeckRowView } from '../deck/entries.ts';
import { deckSlug } from '../deck/ids.ts';
import type { Deck, DeckView } from '../deck/repo.ts';
import type { SearchIndex } from '../index/build.ts';

export interface DeckSummary {
	id: string;
	name: string;
	slug: string;
	format: string | null;
	visibility: Deck['visibility'];
	updatedAt: string;
	/** Main deck and commander. */
	count: number;
	/** null without a format or while the cards are loading. */
	legal: boolean | null;
	price: { cm: number; ct: number } | null;
}

/** A row of "My decks"; without the index, no legality nor price. */
export function deckSummary(
	index: SearchIndex | null,
	deck: Deck,
	cards: DeckCardRow[]
): DeckSummary {
	const count = cards
		.filter((c) => c.board === 'main' || c.board === 'commander')
		.reduce((n, c) => n + c.quantity, 0);
	const base = {
		id: deck.id,
		name: deck.name,
		slug: deckSlug(deck.name),
		format: deck.format,
		visibility: deck.visibility,
		updatedAt: deck.updatedAt.toISOString(),
		count
	};
	if (!index) return { ...base, legal: null, price: null };
	const entries = deckEntries(index, cards);
	const { price } = deckStats(entries);
	return {
		...base,
		legal: deck.format ? checkLegality(deck.format, entries).legal : null,
		price: { cm: price.cm, ct: price.ct }
	};
}

export interface DeckPage {
	deck: {
		id: string;
		name: string;
		slug: string;
		format: string | null;
		description: string;
		visibility: Deck['visibility'];
		updatedAt: string;
		tags: Deck['tags'];
	};
	owner: { displayName: string };
	isOwner: boolean;
	entries: DeckRowView[];
	/** `art_crop` of the cover card, for the social preview. */
	cover: string | null;
}

/** The cover card (§6.6): the chosen one, else the commander, else the first creature of the main deck. */
export function coverOf(deck: Deck, entries: DeckRowView[]): string | null {
	const pick =
		entries.find((e) => deck.coverOracleId && e.oracleId === deck.coverOracleId && e.card) ??
		entries.find((e) => e.board === 'commander' && e.card) ??
		entries.find((e) => e.board === 'main' && e.card?.types.includes('creature')) ??
		entries.find((e) => e.board === 'main' && e.card);
	const image = pick?.card?.image;
	return image ? image.replace('/normal/', '/art_crop/') : null;
}

export function deckPage(index: SearchIndex, view: DeckView): DeckPage {
	const entries = deckEntries(index, view.cards);
	const { deck } = view;
	return {
		deck: {
			id: deck.id,
			name: deck.name,
			slug: deckSlug(deck.name),
			format: deck.format,
			description: deck.description,
			visibility: deck.visibility,
			updatedAt: deck.updatedAt.toISOString(),
			tags: deck.tags
		},
		owner: view.owner,
		isOwner: view.isOwner,
		entries,
		cover: coverOf(deck, entries)
	};
}
