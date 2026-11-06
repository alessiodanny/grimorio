/**
 * The scan's choice in our index (spec fase 10 parte H §2): the model reads, the index decides. A row
 * is recognized only when the index confirms what was read; otherwise up to 3 printings are proposed.
 */
import { normalize } from '../../query/normalize.ts';
import type { IndexedCard, IndexedPrinting } from '../../query/types.ts';
import { SCAN_LIMITS } from '#lib/scan/limits.ts';
import type { Candidate, Reading, ScanResult } from '#lib/scan/types.ts';
import { printingKey, type SearchIndex } from '../index/build.ts';
import { cardsByName, nameDistance } from './names.ts';

/** The row keeps the printing's language, or the one read on an English printing (fase 4 rule). */
const rowLang = (p: IndexedPrinting, lang: string) => (p.lang === 'en' ? lang : p.lang);

function candidateOf(card: IndexedCard, p: IndexedPrinting, lang: string): Candidate {
	const row = rowLang(p, lang);
	const printed = card.localized.find((l) => l.lang === row)?.name ?? null;
	return {
		oracleId: card.oracleId,
		printingId: p.id,
		name: card.name,
		printedName: printed && printed !== card.name ? printed : null,
		set: p.set,
		cn: p.cn,
		lang: row,
		image: p.image?.normal ?? null,
		finishes: [...p.finishes],
		trend: p.trendPrice,
		trendFoil: p.trendPriceFoil,
		released: p.released
	};
}

const numeric = (cn: string) => Number.parseInt(cn, 10);

/** Same set first, then a set sharing its first two letters, then the others; newest first, then by number. */
function rank(set: string | null) {
	const group = (p: IndexedPrinting) =>
		!set ? 0 : p.set === set ? 0 : set.length >= 2 && p.set.startsWith(set.slice(0, 2)) ? 1 : 2;
	return (a: IndexedPrinting, b: IndexedPrinting) =>
		group(a) - group(b) ||
		(a.released < b.released ? 1 : a.released > b.released ? -1 : 0) ||
		(numeric(a.cn) || 0) - (numeric(b.cn) || 0) ||
		(a.cn < b.cn ? -1 : a.cn > b.cn ? 1 : 0);
}

const paper = (p: IndexedPrinting) => !p.digital && !p.hidden;

/** By name: one printing (or one in the set read) is recognized, otherwise the 3 likeliest. */
function byName(
	index: SearchIndex,
	name: string | null,
	set: string | null,
	lang: string,
	foil: boolean,
	first: { card: IndexedCard; printing: IndexedPrinting } | null = null
): ScanResult {
	const cards = name ? cardsByName(index, normalize(name)) : first ? [first.card] : [];
	if (cards.length === 0) return { status: 'unrecognized', name, lang };
	const all = cards.flatMap((card) => card.printings.filter(paper).map((p) => ({ card, p })));
	let pool = all.filter(({ p }) => p.lang === lang);
	if (pool.length === 0) pool = all.filter(({ p }) => p.lang === 'en');
	if (pool.length === 0) pool = all;
	if (pool.length === 0) return { status: 'unrecognized', name, lang };
	const recognized = (card: IndexedCard, p: IndexedPrinting): ScanResult => ({
		status: 'recognized',
		candidate: candidateOf(card, p, lang),
		foil
	});
	if (!first && pool.length === 1) return recognized(pool[0].card, pool[0].p);
	const inSet = set ? pool.filter(({ p }) => p.set === set) : [];
	if (!first && inSet.length === 1) return recognized(inSet[0].card, inSet[0].p);
	const order = rank(set);
	pool.sort((a, b) => order(a.p, b.p));
	if (first) {
		pool = pool.filter(({ p }) => p.id !== first.printing.id);
		pool.unshift({ card: first.card, p: first.printing });
	}
	return {
		status: 'uncertain',
		candidates: pool
			.slice(0, SCAN_LIMITS.candidates)
			.map(({ card, p }) => candidateOf(card, p, lang)),
		foil
	};
}

export function matchReading(index: SearchIndex, reading: Reading | null): ScanResult {
	if (!reading) return { status: 'unrecognized', name: null, lang: null };
	const lang = reading.lang ?? 'en';
	const { name, set, number, foil } = reading;
	if (set && number) {
		const numbers = [...new Set([number, number.replace(/^0+(?=.)/, '')])];
		for (const cn of numbers) {
			for (const l of [lang, 'en']) {
				const card = index.byPrinting.get(printingKey(set, cn, l));
				const printing = card?.printings.find((p) => p.set === set && p.cn === cn && p.lang === l);
				if (!card || !printing || printing.digital) continue;
				if (!name) return byName(index, null, set, lang, foil, { card, printing });
				if (nameDistance(normalize(name), card) !== null)
					return { status: 'recognized', candidate: candidateOf(card, printing, lang), foil };
			}
		}
	}
	return byName(index, name, set, lang, foil);
}

/** A name typed in the field of an unrecognized row. */
export function matchName(index: SearchIndex, name: string, lang: string): ScanResult {
	return byName(index, name, null, lang, false);
}

/** Every paper printing of a card, for «Altra stampa»: the language asked first, then newest. */
export function printingsOf(index: SearchIndex, oracleId: string, lang: string): Candidate[] {
	const card = index.byOracleId.get(oracleId);
	if (!card) return [];
	const order = rank(null);
	return card.printings
		.filter((p) => !p.digital)
		.sort((a, b) => Number(b.lang === lang) - Number(a.lang === lang) || order(a, b))
		.map((p) => candidateOf(card, p, lang));
}
