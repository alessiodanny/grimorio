/**
 * Strategy tags of a deck (spec fase 12 §2): a closed list, chosen by the author, at most three. The
 * keys are stored; the page translates them.
 */
export const DECK_TAGS = [
	'aggro',
	'midrange',
	'control',
	'combo',
	'tempo',
	'ramp',
	'tribal',
	'tokens',
	'aristocrats',
	'voltron',
	'spellslinger',
	'reanimator',
	'burn',
	'mill',
	'stax',
	'budget'
] as const;
export type DeckTag = (typeof DECK_TAGS)[number];
export const MAX_DECK_TAGS = 3;

export const isDeckTag = (value: unknown): value is DeckTag => DECK_TAGS.includes(value as DeckTag);

/** The tags of an input, in the list's order, or null if anything is off. */
export function cleanTags(raw: unknown): DeckTag[] | null {
	if (!Array.isArray(raw) || !raw.every(isDeckTag)) return null;
	const unique = DECK_TAGS.filter((tag) => raw.includes(tag));
	return unique.length <= MAX_DECK_TAGS ? unique : null;
}
