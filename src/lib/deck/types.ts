/**
 * Deck types shared by server and browser (spec fase 4 §6). Pure TypeScript: the editor computes
 * statistics and legality in the browser with the same code the server uses.
 */

import type { PriceTrend } from '../prices/history.ts';

export type Board = 'commander' | 'main' | 'side' | 'maybe';
export const BOARDS: readonly Board[] = ['commander', 'main', 'side', 'maybe'];

/** Colours in WUBRG order; `C` is colourless mana (produced, or `{C}` in a cost). */
export type ManaColor = 'W' | 'U' | 'B' | 'R' | 'G' | 'C';
export const MANA_COLORS: readonly ManaColor[] = ['W', 'U', 'B', 'R', 'G', 'C'];

export type CardType =
	| 'creature'
	| 'planeswalker'
	| 'battle'
	| 'artifact'
	| 'enchantment'
	| 'instant'
	| 'sorcery'
	| 'land';
export const CARD_TYPES: readonly CardType[] = [
	'creature',
	'planeswalker',
	'battle',
	'artifact',
	'enchantment',
	'instant',
	'sorcery',
	'land'
];

export type Pairing =
	'partner' | 'partner-with' | 'friends-forever' | 'choose-background' | 'doctors-companion';

/** What the deck tools need to know about a card: computed on the server from the index. */
export interface DeckCardFacts {
	oracleId: string;
	name: string;
	/**
	 * Name in text exports, as MTG Arena and MTGO write it: the front face of double-faced and adventure
	 * cards, the full name of split cards (`Fire // Ice`).
	 */
	exportName: string;
	manaCost: string;
	/** Symbols of the mana cost, as the index counts them: `{R: 2, '1': 1, 'G/U': 1}`. */
	manaSymbols: Record<string, number>;
	cmc: number;
	/** Main types of the front face, lowercase. */
	types: CardType[];
	/** Supertypes of the front face, lowercase (`legendary`, `basic`, `snow`, …). */
	supertypes: string[];
	/** Subtypes of the front face, lowercase (`background`, `doctor`, …). */
	subtypes: string[];
	/** Colour identity, letters in WUBRG order. */
	identity: string;
	producedMana: ManaColor[];
	legalities: Record<string, string>;
	/**
	 * Copies allowed by the card itself: `Infinity` for "any number of cards named …", 7 or 9 for
	 * "up to seven/nine"; null when the format's limit applies.
	 */
	copyLimit: number | null;
	/** Legendary creature, or a card that says it can be your commander. */
	canBeCommander: boolean;
	pairing: Pairing[];
	/** For "Partner with <name>": the partner's name. */
	partnerWith: string | null;
	/** Image (`normal` size) of the printing shown, or null. */
	image: string | null;
	printing: { id: string; set: string; cn: string; lang: string } | null;
	/** Cardmarket and CardTrader price in EUR (the chosen printing, else the cheapest), or null. */
	priceCm: number | null;
	priceCt: number | null;
	/** 30-day trend of `priceCm`'s printing and finish (fase 10 §4), or null. */
	priceTrend: PriceTrend | null;
}

/** One row of a deck. `card` is null when the card is no longer in the index (§5). */
export interface DeckEntry {
	board: Board;
	quantity: number;
	cardName: string;
	card: DeckCardFacts | null;
	/** Printing chosen for the row; null or missing: none (the cheapest for the price). */
	printingId?: string | null;
}
