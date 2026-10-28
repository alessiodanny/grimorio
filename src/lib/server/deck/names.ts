/**
 * Card names of imported deck lists (spec fase 4 §6.3): English name, each face, the full name with
 * `//`, printed names in other languages (`Fulmine`) and alternative names (`flavor_name`), without
 * caring for case and accents. One lookup table per index, built on first use.
 */
import { normalize } from '#lib/query/normalize.ts';
import type { IndexedCard } from '#lib/query/types.ts';
import type { ParsedLine } from '#lib/deck/text-import.ts';
import type { SearchIndex } from '../index/build.ts';

const tables = new WeakMap<SearchIndex, Map<string, IndexedCard[]>>();

/** `Fire/Ice`, `Fire // Ice`, `Fire//Ice` all become `fire // ice`. */
export const nameKey = (name: string) =>
	normalize(name.trim().replace(/\s*\/\/?\s*/g, ' // ')).replace(/\s+/g, ' ');

function table(index: SearchIndex): Map<string, IndexedCard[]> {
	let names = tables.get(index);
	if (names) return names;
	names = new Map();
	const add = (key: string, card: IndexedCard) => {
		const list = names!.get(key);
		if (!list) names!.set(key, [card]);
		else if (!list.includes(card)) list.push(card);
	};
	// English names first: they win over a printed or alternative name equal to another card's
	for (const card of index.cards) {
		add(nameKey(card.name), card);
		for (const face of card.faces) add(nameKey(face.name), card);
	}
	for (const card of index.cards) {
		for (const l of card.localized) add(nameKey(l.name), card);
		for (const flavor of card.flavorNamesNorm) add(nameKey(flavor), card);
	}
	tables.set(index, names);
	return names;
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
	const names = table(index);
	const resolved: ResolvedLine[] = [];
	const unresolved: ParsedLine[] = [];
	const warnings: NameWarning[] = [];
	for (const line of lines) {
		const candidates = names.get(nameKey(line.name));
		if (!candidates) {
			unresolved.push(line);
			continue;
		}
		// a playable card wins over tokens and other extras with the same name
		const playable = candidates.filter((c) => !c.isExtra);
		const pool = playable.length ? playable : candidates;
		const card = pool[0];
		if (pool.length > 1) warnings.push({ line: line.line, code: 'ambiguous', name: line.name });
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
