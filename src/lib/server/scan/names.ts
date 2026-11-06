/**
 * Names read on a photo against the names of the index (spec fase 10 parte H §2), with a tolerance
 * for reading mistakes: an edit distance of one every six letters of the card's name.
 */
import { normalize } from '../../query/normalize.ts';
import type { IndexedCard } from '../../query/types.ts';
import type { SearchIndex } from '../index/build.ts';

/** Edit distance with adjacent transpositions (optimal string alignment): «Rnig» is one step from «Ring». */
export function editDistance(a: string, b: string): number {
	const rows = a.length + 1;
	const cols = b.length + 1;
	const d: number[][] = Array.from({ length: rows }, (_, i) =>
		Array.from({ length: cols }, (_, j) => (i === 0 ? j : j === 0 ? i : 0))
	);
	for (let i = 1; i < rows; i++) {
		for (let j = 1; j < cols; j++) {
			const cost = a[i - 1] === b[j - 1] ? 0 : 1;
			d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
			if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
				d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
		}
	}
	return d[a.length][b.length];
}

const tolerance = (name: string) =>
	name.length < 5 ? 0 : Math.max(1, Math.floor(name.length / 6));

/** Every normalized name of a card: English, faces, printed names (and their faces), flavor names. */
function namesOf(card: IndexedCard): string[] {
	const names = new Set<string>([card.nameNorm, ...card.flavorNamesNorm]);
	for (const face of card.faces) names.add(face.nameNorm);
	for (const l of card.localized) {
		names.add(l.nameNorm);
		for (const part of l.nameNorm.split(' // ')) names.add(part);
	}
	return [...names].filter((name) => name !== '');
}

/** Smallest distance between the name read and a name of the card, or null when none is within tolerance. */
export function nameDistance(readNorm: string, card: IndexedCard): number | null {
	let best: number | null = null;
	for (const name of namesOf(card)) {
		const distance = editDistance(readNorm, name);
		if (distance <= tolerance(name) && (best === null || distance < best)) best = distance;
	}
	return best;
}

const byNameCache = new WeakMap<SearchIndex, Map<string, IndexedCard[]>>();

function byName(index: SearchIndex): Map<string, IndexedCard[]> {
	let map = byNameCache.get(index);
	if (map) return map;
	map = new Map();
	for (const card of index.cards) {
		for (const name of namesOf(card)) {
			const list = map.get(name);
			if (!list) map.set(name, [card]);
			else if (!list.includes(card)) list.push(card);
		}
	}
	byNameCache.set(index, map);
	return map;
}

/** The cards whose name is closest to the one read: an exact name first, then similar names. */
export function cardsByName(index: SearchIndex, readNorm: string): IndexedCard[] {
	if (readNorm === '') return [];
	const exact = byName(index).get(readNorm);
	if (exact) return exact;
	const map = byName(index);
	const found = new Map<IndexedCard, number>();
	for (const similar of index.trigrams.similar(readNorm, 10, 0.4)) {
		for (const card of map.get(normalize(similar)) ?? []) {
			const distance = nameDistance(readNorm, card);
			if (distance !== null) found.set(card, distance);
		}
	}
	if (found.size === 0) return [];
	const min = Math.min(...found.values());
	return [...found].filter(([, d]) => d === min).map(([card]) => card);
}
