/**
 * Deck-building rules of the formats we know (spec fase 4 §6.5). Format keys are Scryfall's
 * (`legalities`), checked on the data of 2026-10-28. Other formats, Oathbreaker included, have rules of
 * their own: for them only the cards are checked.
 */

export type CommanderKind =
	/** Legendary creature (or "can be your commander"). */
	| 'legendary'
	/** Brawl: also a legendary planeswalker. */
	| 'legendary-or-planeswalker'
	/** Pauper Commander: any creature (the rarity check is out of scope). */
	| 'creature';

export interface FormatRules {
	/** Minimum cards in the main deck (commander included). */
	minMain: number;
	/** Exact size, commander included (formats with a commander). */
	exactMain?: number;
	/** Copies of a card, basic lands aside. */
	maxCopies: number;
	maxSide: number;
	commander: CommanderKind | null;
}

const constructed: FormatRules = { minMain: 60, maxCopies: 4, maxSide: 15, commander: null };
const singleton = (size: number, commander: CommanderKind): FormatRules => ({
	minMain: size,
	exactMain: size,
	maxCopies: 1,
	maxSide: 0,
	commander
});

export const FORMAT_RULES: Readonly<Record<string, FormatRules>> = {
	standard: constructed,
	future: constructed,
	pioneer: constructed,
	modern: constructed,
	legacy: constructed,
	vintage: constructed,
	pauper: constructed,
	premodern: constructed,
	oldschool: constructed,
	historic: constructed,
	timeless: constructed,
	alchemy: constructed,
	commander: singleton(100, 'legendary'),
	brawl: singleton(100, 'legendary-or-planeswalker'),
	standardbrawl: singleton(60, 'legendary-or-planeswalker'),
	paupercommander: singleton(100, 'creature')
};

/** Formats offered in the editor, the known ones first. */
export const FORMATS: readonly string[] = [
	...Object.keys(FORMAT_RULES),
	'oathbreaker',
	'duel',
	'predh',
	'penny',
	'gladiator',
	'competitivebrawl'
];
