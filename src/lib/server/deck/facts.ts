/**
 * From the search index to what the deck tools need (spec fase 4 §6.5). Runs on the server; the
 * editor receives the facts of its cards with the page and with every change.
 */
import { B, G, R, U, W } from '#lib/query/colors.ts';
import type { IndexedCard, IndexedPrinting } from '#lib/query/types.ts';
import {
	CARD_TYPES,
	type CardType,
	type DeckCardFacts,
	type ManaColor,
	type Pairing
} from '#lib/deck/types.ts';
import type { SearchIndex } from '../index/build.ts';

const IDENTITY_BITS: Array<[string, number]> = [
	['W', W],
	['U', U],
	['B', B],
	['R', R],
	['G', G]
];

/** Layouts whose cards both halves name in Arena and MTGO lists (`Fire // Ice`). */
const SPLIT_LAYOUTS = new Set(['split', 'aftermath']);

const NUMBER_WORDS: Record<string, number> = {
	two: 2,
	three: 3,
	four: 4,
	five: 5,
	six: 6,
	seven: 7,
	eight: 8,
	nine: 9,
	ten: 10
};

/** Types, supertypes and subtypes of a type line ("Legendary Creature — Elf Druid"). */
export function parseTypeLine(typeLine: string): {
	types: CardType[];
	supertypes: string[];
	subtypes: string[];
} {
	const [left, right = ''] = typeLine.split(/\s+[—-]\s+/, 2);
	const words = left.toLowerCase().split(/\s+/).filter(Boolean);
	const types = CARD_TYPES.filter((t) => words.includes(t));
	const supertypes = words.filter(
		(w) => !(CARD_TYPES as readonly string[]).includes(w) && w !== 'kindred' && w !== 'tribal'
	);
	const subtypes = right.toLowerCase().split(/\s+/).filter(Boolean);
	return { types, supertypes, subtypes };
}

/** "A deck can have any number of cards named …" (Infinity), "up to seven …" (7), or null. */
export function copyLimitOf(text: string): number | null {
	if (/a deck can have any number of cards named/i.test(text)) return Infinity;
	const upTo = /a deck can have up to (\w+) cards named/i.exec(text);
	return upTo ? (NUMBER_WORDS[upTo[1].toLowerCase()] ?? null) : null;
}

/** Pairing abilities of commanders, from the rules text (one ability per line). */
export function pairingOf(text: string): { pairing: Pairing[]; partnerWith: string | null } {
	const pairing: Pairing[] = [];
	let partnerWith: string | null = null;
	for (const line of text.split('\n').map((l) => l.trim())) {
		const withName = /^Partner with ([^(]+?)\s*(?:\(|$)/.exec(line);
		if (withName) {
			pairing.push('partner-with');
			partnerWith = withName[1].trim();
		} else if (/^Partner(?:\s*\(|$)/.test(line)) pairing.push('partner');
		else if (/^Friends forever(?:\s*\(|$)/i.test(line)) pairing.push('friends-forever');
		else if (/^Choose a Background(?:\s*\(|$)/i.test(line)) pairing.push('choose-background');
		else if (/^Doctor['’]s companion(?:\s*\(|$)/i.test(line)) pairing.push('doctors-companion');
	}
	return { pairing, partnerWith };
}

const minOf = (values: Array<number | null>) => {
	const known = values.filter((v): v is number => v !== null);
	return known.length ? Math.min(...known) : null;
};

/** The paper printing whose Cardmarket price is the lowest (ties: the first), as `priceCm` picks it. */
const cheapest = (paper: IndexedPrinting[]) => {
	const price = minOf(paper.map((p) => p.cm));
	return price === null ? undefined : paper.find((p) => p.cm === price);
};

/** The facts of one card; `printingId` is the preferred printing of the deck row (null: the cheapest). */
export function factsOf(card: IndexedCard, printingId: string | null): DeckCardFacts {
	const front = card.faces[0];
	const text = card.faces.map((f) => f.text).join('\n');
	const chosen: IndexedPrinting | undefined = printingId
		? card.printings.find((p) => p.id === printingId)
		: undefined;
	const shown = chosen ?? card.printings[card.preferred];
	const paper = card.printings.filter((p) => !p.digital);
	const { pairing, partnerWith } = pairingOf(text);
	const parsed = parseTypeLine(front.typeLine);
	return {
		oracleId: card.oracleId,
		name: card.name,
		exportName: SPLIT_LAYOUTS.has(card.layout) ? card.name : front.name,
		manaCost: card.manaCost,
		manaSymbols: card.manaSymbols,
		cmc: card.cmc,
		...parsed,
		identity: IDENTITY_BITS.filter(([, bit]) => card.identityMask & bit)
			.map(([letter]) => letter)
			.join(''),
		producedMana: card.producedMana as ManaColor[],
		legalities: card.legalities,
		copyLimit: copyLimitOf(text),
		canBeCommander:
			(parsed.supertypes.includes('legendary') && parsed.types.includes('creature')) ||
			/can be your commander/i.test(text),
		pairing,
		partnerWith,
		image: shown?.image?.normal ?? card.printings[card.preferred]?.image?.normal ?? null,
		printing: shown ? { id: shown.id, set: shown.set, cn: shown.cn, lang: shown.lang } : null,
		priceCm: chosen ? chosen.cm : minOf(paper.map((p) => p.cm)),
		priceCt: chosen ? chosen.ct : minOf(paper.map((p) => p.ct)),
		priceTrend: (chosen ?? cheapest(paper))?.priceTrend ?? null
	};
}

/** Facts of a card of the index, or null if the card is gone. */
export function cardFacts(
	index: SearchIndex,
	oracleId: string,
	printingId: string | null
): DeckCardFacts | null {
	const card = index.byOracleId.get(oracleId);
	return card ? factsOf(card, printingId) : null;
}
