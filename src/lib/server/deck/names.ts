/**
 * Card names of imported deck lists (spec fase 4 §6.3): English name, each face, the full name with
 * `//`, printed names in other languages (`Fulmine`) and alternative names (`flavor_name`), without
 * caring for case and accents. One lookup table per index, built on first use.
 */
import { normalize } from '#lib/query/normalize.ts';
import type { IndexedCard } from '#lib/query/types.ts';
import type { ParsedLine } from '#lib/deck/text-import.ts';
import type { SearchIndex } from '../index/build.ts';

/**
 * How a name matches a card, best first: the full English name, then a face, then a printed name in
 * another language or an alternative name. "Swords to Plowshares" is a card and the back face of
 * "Emeritus of Truce // Swords to Plowshares": the card wins.
 */
const Rank = { Name: 0, Face: 1, Other: 2 } as const;
type Rank = (typeof Rank)[keyof typeof Rank];

const tables = new WeakMap<SearchIndex, Map<string, Array<{ card: IndexedCard; rank: Rank }>>>();

/** `Fire/Ice`, `Fire // Ice`, `Fire//Ice` all become `fire // ice`. */
export const nameKey = (name: string) =>
	normalize(name.trim().replace(/\s*\/\/?\s*/g, ' // ')).replace(/\s+/g, ' ');

function table(index: SearchIndex): Map<string, Array<{ card: IndexedCard; rank: Rank }>> {
	let names = tables.get(index);
	if (names) return names;
	const built = new Map<string, Array<{ card: IndexedCard; rank: Rank }>>();
	const add = (key: string, card: IndexedCard, rank: Rank) => {
		const list = built.get(key);
		if (!list) built.set(key, [{ card, rank }]);
		else if (!list.some((m) => m.card === card)) list.push({ card, rank });
	};
	for (const card of index.cards) add(nameKey(card.name), card, Rank.Name);
	for (const card of index.cards)
		for (const face of card.faces) add(nameKey(face.name), card, Rank.Face);
	for (const card of index.cards) {
		for (const l of card.localized) add(nameKey(l.name), card, Rank.Other);
		for (const flavor of card.flavorNamesNorm) add(nameKey(flavor), card, Rank.Other);
	}
	tables.set(index, (names = built));
	return names;
}

/**
 * The card with this name: the best kind of match (§Rank), and a playable card over tokens and other
 * extras with the same name. `ambiguous` when several cards were left to choose from.
 */
export function findCard(
	index: SearchIndex,
	name: string
): { card: IndexedCard; ambiguous: boolean } | null {
	const matches = table(index).get(nameKey(name));
	if (!matches) return null;
	const best = Math.min(...matches.map((m) => m.rank));
	const candidates = matches.filter((m) => m.rank === best).map((m) => m.card);
	const playable = candidates.filter((c) => !c.isExtra);
	const pool = playable.length ? playable : candidates;
	return { card: pool[0], ambiguous: pool.length > 1 };
}

export interface ResolvedLine extends ParsedLine {
	oracleId: string;
	printingId: string | null;
	cardName: string;
}

export type NameWarning = { line: number; code: 'printing-not-found' | 'ambiguous'; name: string };

export function resolveNames(
	index: SearchIndex,
	lines: ParsedLine[]
): { resolved: ResolvedLine[]; unresolved: ParsedLine[]; warnings: NameWarning[] } {
	const resolved: ResolvedLine[] = [];
	const unresolved: ParsedLine[] = [];
	const warnings: NameWarning[] = [];
	for (const line of lines) {
		const found = findCard(index, line.name);
		if (!found) {
			unresolved.push(line);
			continue;
		}
		const { card } = found;
		if (found.ambiguous) warnings.push({ line: line.line, code: 'ambiguous', name: line.name });
		let printingId: string | null = null;
		if (line.set) {
			const matches = card.printings.filter(
				(p) => p.set === line.set && (line.cn === undefined || p.cn === line.cn)
			);
			const printing = matches.find((p) => p.lang === 'en') ?? matches[0];
			if (printing) printingId = printing.id;
			else warnings.push({ line: line.line, code: 'printing-not-found', name: line.name });
		}
		resolved.push({ ...line, oracleId: card.oracleId, printingId, cardName: card.name });
	}
	return { resolved, unresolved, warnings };
}
