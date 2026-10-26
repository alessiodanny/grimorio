import type { Node, ParseError } from '../../query/ast.ts';
import {
	compileQuery,
	type CompiledQuery,
	type OrderKey,
	type Warning
} from '../../query/compile.ts';
import { isCJK, normalize } from '../../query/normalize.ts';
import { nameMatchLang } from '../../query/operators/text.ts';
import { parse } from '../../query/parser.ts';
import type { ImageRef, IndexedCard, IndexedPrinting } from '../../query/types.ts';
import type { SearchIndex } from '../index/build.ts';
import { LruCache } from './cache.ts';

export const PAGE_SIZE = 60;
export const CACHE_SIZE = 1000;
const MAX_SUGGESTIONS = 5;
const MIN_SUGGESTION_SIMILARITY = 0.3;

export interface ResultItem {
	oracleId: string;
	printingId: string;
	name: string;
	displayName: string;
	lang: string;
	manaCost: string;
	typeLine: string;
	power: string | null;
	toughness: string | null;
	set: string;
	cn: string;
	image: ImageRef | null;
	eur: number | null;
	usd: number | null;
}

export type SearchResponse =
	| {
			ok: true;
			total: number;
			page: number;
			hasMore: boolean;
			tookMs: number;
			warnings: Warning[];
			results: ResultItem[];
			suggestions: string[];
	  }
	| { ok: false; error: ParseError };

interface Row {
	card: IndexedCard;
	p: IndexedPrinting;
}

// La cache vale per un solo indice: quando cambia l'identità di `SearchIndex` si svuota.
const cache = new LruCache<SearchResponse>(CACHE_SIZE);
let cachedFor: SearchIndex | null = null;

const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const compareName = (a: IndexedCard, b: IndexedCard) =>
	compareText(a.nameNorm, b.nameNorm) || compareText(a.name, b.name);
const cnCollator = new Intl.Collator('en', { numeric: true });
const compareCn = (a: string, b: string) => cnCollator.compare(a, b);

/** Come Scryfall, le stampe nascoste (memorabilia, playtest) contano solo con include:extras. */
const isVisible = (query: CompiledQuery, p: IndexedPrinting) => query.includeExtras || !p.hidden;

/**
 * Stampa da mostrare: quella nella lingua in cui un termine nome corrisponde, altrimenti la preferita.
 * Con operatori a livello di stampa la carta corrisponde solo se una stampa soddisfa tutta la query
 * (Scryfall): si mostra la prima che la soddisfa nello stesso ordine di preferenza; nessuna → undefined.
 */
function displayedPrinting(card: IndexedCard, query: CompiledQuery): IndexedPrinting | undefined {
	const accepts = (p: IndexedPrinting) =>
		!query.printingLevel || (isVisible(query, p) && query.predicate(card, p));
	for (const term of query.nameTerms) {
		const lang = nameMatchLang(card, term);
		if (lang === null || lang === 'en') continue;
		const match = card.printings.find((p) => p.lang === lang && accepts(p));
		if (match) return match;
	}
	const preferred = card.printings[card.preferred];
	if (preferred && accepts(preferred)) return preferred;
	return query.printingLevel ? card.printings.find(accepts) : preferred;
}

function toResultItem({ card, p }: Row): ResultItem {
	const localized = p.lang === 'en' ? undefined : card.localized.find((l) => l.lang === p.lang);
	return {
		oracleId: card.oracleId,
		printingId: p.id,
		name: card.name,
		displayName: localized?.name ?? card.name,
		lang: p.lang,
		manaCost: card.manaCost,
		typeLine: card.faces.map((f) => f.typeLine).join(' // '),
		power: card.powerRaw,
		toughness: card.toughnessRaw,
		set: p.set,
		cn: p.cn,
		image: p.image,
		eur: p.eur,
		usd: p.usd
	};
}

type Key = number | string | null;

/** Chiave di ordinamento di una riga; `null` = valore mancante (sempre in fondo). */
const SORT_KEYS: Record<OrderKey, (row: Row) => Key> = {
	name: () => null, // il confronto per nome è già lo spareggio
	mv: ({ card }) => card.cmc,
	released: ({ p }) => p.released,
	edhrec: ({ card }) => card.edhrecRank,
	rarity: ({ p }) => p.rarityRank,
	color: ({ card }) => card.colorMask,
	power: ({ card }) => card.power,
	toughness: ({ card }) => card.toughness,
	set: ({ p }) => p.released,
	eur: ({ p }) => p.eur,
	usd: ({ p }) => p.usd
};

// Posizione di ogni carta nell'ordine per nome, calcolata una volta per indice: i confronti
// dell'ordinamento diventano sottrazioni invece di confronti tra stringhe.
const nameRanks = new WeakMap<SearchIndex, Map<IndexedCard, number>>();
function nameRankOf(index: SearchIndex): Map<IndexedCard, number> {
	let ranks = nameRanks.get(index);
	if (!ranks) {
		ranks = new Map([...index.cards].sort(compareName).map((card, i) => [card, i]));
		nameRanks.set(index, ranks);
	}
	return ranks;
}

function sortRows(rows: Row[], query: CompiledQuery, index: SearchIndex): void {
	const { order, dir } = query;
	const sign = dir === 'desc' ? -1 : 1;
	const ranks = nameRankOf(index);
	// chiavi calcolate una volta per riga, non a ogni confronto
	const keyOf = SORT_KEYS[order];
	const keyed = rows.map((row) => ({ row, rank: ranks.get(row.card) ?? 0, key: keyOf(row) }));
	type Keyed = (typeof keyed)[number];

	const compare = (a: Keyed, b: Keyed): number => {
		if (order === 'name') return sign * (a.rank - b.rank);
		const ka = a.key;
		const kb = b.key;
		if (ka === null || kb === null) {
			if (ka !== kb) return ka === null ? 1 : -1; // i null in fondo, qualunque sia `dir`
			return a.rank - b.rank;
		}
		let result =
			typeof ka === 'number' && typeof kb === 'number' ? ka - kb : compareText(`${ka}`, `${kb}`);
		if (result === 0 && order === 'set') result = compareCn(a.row.p.cn, b.row.p.cn);
		return sign * result || a.rank - b.rank;
	};
	keyed.sort(compare);
	for (let i = 0; i < keyed.length; i++) rows[i] = keyed[i].row;
}

/** I suggerimenti hanno senso solo per query fatte di soli termini nome in AND, senza negazioni. */
function isNameOnly(node: Node | null): boolean {
	if (node === null) return false;
	if (node.kind === 'term') return node.key === null;
	if (node.kind === 'and') return node.children.every(isNameOnly);
	return false;
}

function run(index: SearchIndex, q: string, page: number): SearchResponse {
	const started = performance.now();
	const parsed = parse(q);
	if (!parsed.ok) return { ok: false, error: parsed.error };

	const { query, warnings } = compileQuery(parsed.ast);
	const finish = (total: number, results: ResultItem[], suggestions: string[]): SearchResponse => ({
		ok: true,
		total,
		page,
		hasMore: page * PAGE_SIZE < total,
		tookMs: Math.round((performance.now() - started) * 100) / 100,
		warnings,
		results,
		suggestions
	});
	if (query.isEmpty) return finish(0, [], []);

	const rows: Row[] = [];
	for (const card of index.cards) {
		if (query.unique === 'prints') {
			const cardLevel = !query.printingLevel;
			if ((cardLevel || query.cardPrefilter) && !query.predicate(card)) continue;
			for (const p of card.printings)
				if (isVisible(query, p) && (cardLevel || query.predicate(card, p))) rows.push({ card, p });
		} else if (
			query.printingLevel ? !query.cardPrefilter || query.predicate(card) : query.predicate(card)
		) {
			const p = displayedPrinting(card, query);
			if (p) rows.push({ card, p });
		}
	}
	sortRows(rows, query, index);

	const offset = (page - 1) * PAGE_SIZE;
	const results = rows.slice(offset, offset + PAGE_SIZE).map(toResultItem);

	let suggestions: string[] = [];
	if (rows.length === 0 && isNameOnly(parsed.ast)) {
		const text = query.nameTerms.join(' ');
		if (!isCJK(text)) {
			suggestions = index.trigrams.similar(
				normalize(text),
				MAX_SUGGESTIONS,
				MIN_SUGGESTION_SIMILARITY
			);
		}
	}
	return finish(rows.length, results, suggestions);
}

/**
 * Esegue una ricerca: parse → compile → filtro → ordinamento → pagina (60), con cache LRU.
 * `cache: false` esegue sempre la query senza leggere né scrivere la cache (benchmark).
 */
export function search(
	index: SearchIndex,
	q: string,
	opts: { page: number; cache?: boolean }
): SearchResponse {
	if (opts.cache === false) return run(index, q, opts.page);
	if (cachedFor !== index) {
		cache.clear();
		cachedFor = index;
	}
	const key = `${q.trim()}\u0000${opts.page}`;
	const hit = cache.get(key);
	if (hit) return hit;
	const response = run(index, q, opts.page);
	cache.set(key, response);
	return response;
}
