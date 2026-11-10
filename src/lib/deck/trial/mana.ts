/**
 * What a card does for the mana of the simulation (spec fase 10 §6.4), read from its front face:
 * types, rules text and Scryfall's `produced_mana`. It works on most cards, not on all of them, and
 * the page says so; reminder text in brackets is ignored (a Treasure's «Add» is not the card's).
 */
import type { CardType, ManaColor } from '../types.ts';
import type { ManaRole } from './types.ts';

export interface ManaInput {
	types: CardType[];
	text: string;
	producedMana: ManaColor[];
}

const NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };

/** «Search your library for … a land (or basic land type) card … onto the battlefield». */
const SEARCH_LAND =
	/search your library for [^.]*?\b(?:lands?|plains|islands?|swamps?|mountains?|forests?)\b[^.]*?\bcards?\b[^.]*?onto the battlefield( tapped)?/i;

const PERMANENTS: readonly CardType[] = ['artifact', 'enchantment', 'planeswalker', 'battle'];

const sentencesOf = (text: string) => text.split(/\n|(?<=\.)\s+/).filter(Boolean);

/** Lands that the text says always enter tapped: not «unless …», not «If you don't …». */
const alwaysTapped = (text: string) =>
	sentencesOf(text).some(
		(s) =>
			/\benters (?:the battlefield )?tapped\b/i.test(s) &&
			!/\bunless\b|\bif you don['’]t\b/i.test(s)
	);

/**
 * How much mana the first «Add …» makes, less the generic mana its activation costs: «two mana» → 2,
 * «{C}{C}» → 2, «{G}, {W}, or {U}» → 1, a Signet's «{1}, {T}: Add {W}{U}» → 1.
 */
function amountOf(text: string): number {
	const ability = /(?:^|\n)([^\n:]*):\s*Add ([^.\n]*)/.exec(text) ?? /()\bAdd ([^.\n]*)/.exec(text);
	const [paid, clause] = [ability?.[1] ?? '', ability?.[2] ?? ''];
	const word = /^(\w+) mana\b/i.exec(clause)?.[1].toLowerCase();
	const made =
		word && NUMBERS[word]
			? NUMBERS[word]
			: clause.split(/,\s*(?:or\s+)?|\s+or\s+/)[0].match(/\{[^}]+\}/g)?.length || 1;
	const generic = [...paid.matchAll(/\{(\d+)\}/g)].reduce((sum, m) => sum + Number(m[1]), 0);
	return Math.max(1, made - generic);
}

/** Lands a ramp spell puts onto the battlefield: «put one … onto» → 1, «up to two …» → 2. */
function rampLands(text: string): number {
	if (/\bput one\b[^.]*onto the battlefield/i.test(text)) return 1;
	const word = /search your library for (?:up to )?(\w+)/i.exec(text)?.[1].toLowerCase();
	return (word && NUMBERS[word]) || 1;
}

export function manaRole(card: ManaInput, deckColors: ManaColor[]): ManaRole {
	const text = card.text.replace(/\([^)]*\)/g, '');
	if (card.types.includes('land')) {
		if (card.producedMana.length === 0) {
			const search = SEARCH_LAND.exec(text);
			if (search)
				return { kind: 'land', colors: [...deckColors], tapped: !!search[1], fetch: true };
		}
		return {
			kind: 'land',
			colors: [...card.producedMana],
			tapped: alwaysTapped(text),
			fetch: false
		};
	}
	const creature = card.types.includes('creature');
	const permanent = creature || card.types.some((t) => PERMANENTS.includes(t));
	if (permanent && card.producedMana.length > 0 && /\bAdd\b/.test(text))
		return {
			kind: creature ? 'dork' : 'rock',
			colors: [...card.producedMana],
			amount: amountOf(text)
		};
	if (SEARCH_LAND.test(text)) return { kind: 'ramp', lands: rampLands(text) };
	return { kind: 'none' };
}
