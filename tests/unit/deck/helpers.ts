import type { Board, DeckCardFacts, DeckEntry } from '../../../src/lib/deck/types.ts';

let seq = 0;

/** A card for the deck tests: a vanilla common legal everywhere, unless told otherwise. */
export function card(name: string, over: Partial<DeckCardFacts> = {}): DeckCardFacts {
	return {
		oracleId: `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`,
		name,
		exportName: name,
		manaCost: '{1}',
		manaSymbols: { '1': 1 },
		cmc: 1,
		types: ['creature'],
		supertypes: [],
		subtypes: [],
		identity: '',
		producedMana: [],
		legalities: new Proxy({}, { get: () => 'legal' }) as Record<string, string>,
		copyLimit: null,
		canBeCommander: false,
		pairing: [],
		partnerWith: null,
		image: null,
		printing: null,
		priceCm: null,
		priceCt: null,
		priceTrend: null,
		...over
	};
}

export const legalIn = (status: Record<string, string>): Record<string, string> =>
	new Proxy(status, { get: (t, k: string) => t[k] ?? 'legal' });

export const entry = (
	board: Board,
	quantity: number,
	c: DeckCardFacts | null,
	name?: string
): DeckEntry => ({
	board,
	quantity,
	card: c,
	cardName: name ?? c?.name ?? 'Unknown'
});

export const basic = (name: string, color: 'W' | 'U' | 'B' | 'R' | 'G') =>
	card(name, {
		types: ['land'],
		supertypes: ['basic'],
		manaCost: '',
		manaSymbols: {},
		cmc: 0,
		producedMana: [color]
	});
