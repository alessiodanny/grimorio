/**
 * Deck statistics (spec fase 4 §6.5). Main deck and commander count; the sideboard counts only in the
 * board totals and the price; the maybeboard counts nowhere but its own total.
 */
import {
	BOARDS,
	CARD_TYPES,
	MANA_COLORS,
	type Board,
	type CardType,
	type DeckCardFacts,
	type DeckEntry,
	type ManaColor
} from './types.ts';

/** Curve columns: mana value 0–6, then 7 and more. */
export const CURVE_MAX = 7;

export interface DeckStats {
	/** Copies per board. */
	counts: Record<Board, number>;
	/** Copies of cards no longer in the index, outside the maybeboard. */
	unknown: number;
	/** Non-land cards of main and commander by mana value; index 7 is "7+". */
	curve: Array<{ permanents: number; spells: number }>;
	/** Coloured symbols in the costs (hybrid ones count for each colour, Phyrexian for theirs). */
	pips: Record<ManaColor, number>;
	/** Lands that produce each colour (copies). */
	landSources: Record<ManaColor, number>;
	/** Colour identity of main, sideboard and commander, letters in WUBRG order. */
	identity: string;
	types: Record<CardType, number>;
	/** Total in EUR of main, sideboard and commander; `missing` counts copies without a price. */
	price: { cm: number; ct: number; missingCm: number; missingCt: number };
}

const zero = <K extends string>(keys: readonly K[]) =>
	Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;

const PERMANENT_TYPES: ReadonlySet<CardType> = new Set([
	'creature',
	'planeswalker',
	'battle',
	'artifact',
	'enchantment',
	'land'
]);

export const isLand = (card: DeckCardFacts) => card.types.includes('land');
export const isPermanent = (card: DeckCardFacts) => card.types.some((t) => PERMANENT_TYPES.has(t));

/** Coloured mana symbols of a cost, by colour: `{G/U}` gives one G and one U. */
export function pipsOf(manaSymbols: Record<string, number>): Partial<Record<ManaColor, number>> {
	const pips: Partial<Record<ManaColor, number>> = {};
	for (const [symbol, count] of Object.entries(manaSymbols)) {
		for (const part of new Set(symbol.split('/'))) {
			if ((MANA_COLORS as readonly string[]).includes(part))
				pips[part as ManaColor] = (pips[part as ManaColor] ?? 0) + count;
		}
	}
	return pips;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function deckStats(entries: DeckEntry[]): DeckStats {
	const counts = zero(BOARDS);
	const curve = Array.from({ length: CURVE_MAX + 1 }, () => ({ permanents: 0, spells: 0 }));
	const pips = zero(MANA_COLORS);
	const landSources = zero(MANA_COLORS);
	const types = zero(CARD_TYPES);
	const identity = new Set<string>();
	const price = { cm: 0, ct: 0, missingCm: 0, missingCt: 0 };
	let unknown = 0;

	for (const { board, quantity, card } of entries) {
		counts[board] += quantity;
		if (board === 'maybe') continue;
		if (!card) {
			unknown += quantity;
			continue;
		}
		for (const letter of card.identity) identity.add(letter);
		if (card.priceCm === null) price.missingCm += quantity;
		else price.cm += card.priceCm * quantity;
		if (card.priceCt === null) price.missingCt += quantity;
		else price.ct += card.priceCt * quantity;
		if (board === 'side') continue;

		for (const type of card.types) types[type] += quantity;
		if (isLand(card)) {
			for (const color of card.producedMana) landSources[color] += quantity;
		} else {
			const column = curve[Math.min(Math.floor(card.cmc), CURVE_MAX)];
			if (isPermanent(card)) column.permanents += quantity;
			else column.spells += quantity;
		}
		for (const [color, n] of Object.entries(pipsOf(card.manaSymbols)))
			pips[color as ManaColor] += n * quantity;
	}

	return {
		counts,
		unknown,
		curve,
		pips,
		landSources,
		identity: 'WUBRG'
			.split('')
			.filter((c) => identity.has(c))
			.join(''),
		types,
		price: { ...price, cm: round2(price.cm), ct: round2(price.ct) }
	};
}
