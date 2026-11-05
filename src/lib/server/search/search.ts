import type { Node, ParseError } from '../../query/ast.ts';
import type { PriceTrend } from '#lib/prices/history.ts';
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
	/** Minimi Cardmarket e CardTrader (nella lingua) della stampa mostrata. */
	cm: number | null;
	ct: number | null;
	/** 30-day trend of `cm` (fase 10 §4). */
	trend: PriceTrend | null;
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
		usd: p.usd,
		cm: p.cm,
		ct: p.ct,
		trend: p.priceTrend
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
	usd: ({ p }) => p.usd,
	cm: ({ p }) => p.cm,
	ct: ({ p }) => p.ct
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

/**
 * Le prime `limit` righe nell'ordine della query (`order`, `dir`, poi nome, poi posizione: un
 * ordine totale, quindi ogni pagina è la stessa fetta). Le chiavi si calcolano una volta per riga;
 * se la pagina chiede poche righe di un insieme grande si usa un heap invece dell'ordinamento
 * completo (unique:prints può dare 250.000 righe per mostrarne 60).
 */
function topRows(rows: Row[], query: CompiledQuery, index: SearchIndex, limit: number): Row[] {
	const { order, dir } = query;
	const sign = dir === 'desc' ? -1 : 1;
	const nameRank = nameRankOf(index);
	const n = rows.length;
	const ranks = new Int32Array(n);
	const keys: Key[] = new Array(n);
	const keyOf = SORT_KEYS[order];
	for (let i = 0; i < n; i++) {
		ranks[i] = nameRank.get(rows[i].card) ?? 0;
		keys[i] = keyOf(rows[i]);
	}
	const compare = (a: number, b: number): number => {
		if (order !== 'name') {
			const ka = keys[a];
			const kb = keys[b];
			if (ka === null || kb === null) {
				if (ka !== kb) return ka === null ? 1 : -1; // i null in fondo, qualunque sia `dir`
			} else {
				let result =
					typeof ka === 'number' && typeof kb === 'number'
						? ka - kb
						: compareText(`${ka}`, `${kb}`);
				if (result === 0 && order === 'set') result = compareCn(rows[a].p.cn, rows[b].p.cn);
				if (result) return sign * result;
			}
		}
		const byName = order === 'name' ? sign * (ranks[a] - ranks[b]) : ranks[a] - ranks[b];
		return byName || a - b;
	};

	let picked: number[];
	if (limit * 4 >= n) {
		picked = Array.from({ length: n }, (_, i) => i).sort(compare);
	} else {
		// max-heap of the `limit` best rows seen so far: the root is the worst of them
		const heap: number[] = [];
		const swap = (i: number, j: number) => {
			const t = heap[i];
			heap[i] = heap[j];
			heap[j] = t;
		};
		for (let i = 0; i < n; i++) {
			if (heap.length < limit) {
				heap.push(i);
				for (let c = heap.length - 1; c > 0;) {
					const parent = (c - 1) >> 1;
					if (compare(heap[c], heap[parent]) <= 0) break;
					swap(c, parent);
					c = parent;
				}
			} else if (compare(i, heap[0]) < 0) {
				heap[0] = i;
				for (let c = 0; ;) {
					const l = 2 * c + 1;
					const r = l + 1;
					let big = c;
					if (l < heap.length && compare(heap[l], heap[big]) > 0) big = l;
					if (r < heap.length && compare(heap[r], heap[big]) > 0) big = r;
					if (big === c) break;
					swap(c, big);
					c = big;
				}
			}
		}
		picked = heap.sort(compare);
	}
	return picked.slice(0, limit).map((i) => rows[i]);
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
	const offset = (page - 1) * PAGE_SIZE;
	const top = topRows(rows, query, index, offset + PAGE_SIZE);
	const results = top.slice(offset, offset + PAGE_SIZE).map(toResultItem);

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
