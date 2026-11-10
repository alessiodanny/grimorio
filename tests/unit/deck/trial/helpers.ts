import { costOf } from '../../../../src/lib/deck/trial/pay.ts';
import type { ManaRole, TrialCard, TrialDeck } from '../../../../src/lib/deck/trial/types.ts';
import type { ManaColor } from '../../../../src/lib/deck/types.ts';

let seq = 0;

/** A card of a trial deck: `symbols` as the index counts them (`{'2': 1, G: 1}`). */
export function trialCard(
	name: string,
	symbols: Record<string, number> = {},
	mana: ManaRole = { kind: 'none' },
	over: Partial<TrialCard> = {}
): TrialCard {
	const cost = costOf(symbols);
	return {
		oracleId: `00000000-0000-4000-9000-${String(++seq).padStart(12, '0')}`,
		name,
		image: null,
		quantity: 1,
		cmc: cost.generic + cost.pips.length,
		cost,
		mana,
		key: false,
		...over
	};
}

export const land = (colors: ManaColor[], tapped = false): ManaRole => ({
	kind: 'land',
	colors,
	tapped,
	fetch: false
});

export const deckOf = (
	cards: TrialCard[],
	commanders: TrialCard[] = [],
	colors: ManaColor[] = ['G']
): TrialDeck => ({ cards, commanders, colors });

/** The library in this order, by card name; every name must be in the deck. */
export function libraryOf(deck: TrialDeck, names: string[]): number[] {
	return names.map((name) => {
		const i = deck.cards.findIndex((c) => c.name === name);
		if (i < 0) throw new Error(`no ${name}`);
		return i;
	});
}

/** Every copy of every card, in deck order. */
export const allCopies = (deck: TrialDeck): number[] =>
	deck.cards.flatMap((c, i) => Array.from({ length: c.quantity }, () => i));
