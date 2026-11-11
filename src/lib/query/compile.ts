import type { Node, Op, Value } from './ast.ts';
import { diagnostic, type Diagnostic } from './diagnostics.ts';
import { normalize } from './normalize.ts';
import { findOperator, knownKeys, suggestKey } from './operators/index.ts';
import './operators/all.ts';
import type { Predicate } from './types.ts';

export type OrderKey =
	| 'name'
	| 'mv'
	| 'released'
	| 'edhrec'
	| 'rarity'
	| 'color'
	| 'power'
	| 'toughness'
	| 'set'
	| 'eur'
	| 'usd'
	| 'cm'
	| 'ct';
/** Avviso su un termine ignorato: codice, parametri e testo italiano (vedi diagnostics.ts) più la posizione. */
export type Warning = Diagnostic & { start: number; end: number };
export interface CompiledQuery {
	predicate: Predicate; // include già il filtro extras
	order: OrderKey;
	dir: 'asc' | 'desc';
	unique: 'cards' | 'prints';
	includeExtras: boolean;
	nameTerms: string[]; // valori normalizzati dei termini con key null non negati
	/**
	 * La query usa operatori a livello di stampa: con `unique:cards` una carta corrisponde se
	 * una sua stampa soddisfa l'intero predicato (come Scryfall), non termine per termine.
	 */
	printingLevel: boolean;
	/**
	 * Con `printingLevel`, nessun termine di stampa è negato: allora `predicate(card)` (basta una
	 * stampa per termine) è una condizione necessaria e la ricerca lo usa come filtro rapido.
	 */
	cardPrefilter: boolean;
	isEmpty: boolean; // ast null
}

export const ORDER_KEYS: readonly OrderKey[] = [
	'name',
	'mv',
	'released',
	'edhrec',
	'rarity',
	'color',
	'power',
	'toughness',
	'set',
	'eur',
	'usd',
	'cm',
	'ct'
];
export const MODIFIER_KEYS = ['order', 'dir', 'unique', 'include'];

type Options = Pick<CompiledQuery, 'order' | 'dir' | 'unique' | 'includeExtras'>;

/**
 * Compila l'AST in un unico predicato più le opzioni (`order`, `dir`, `unique`, `include:extras`).
 * I termini ignorati (chiave sconosciuta, valore non valido) producono un warning e non filtrano nulla.
 */
export function compileQuery(ast: Node | null): { query: CompiledQuery; warnings: Warning[] } {
	const warnings: Warning[] = [];
	const options: Options = { order: 'name', dir: 'asc', unique: 'cards', includeExtras: false };
	const nameTerms: string[] = [];
	let printingLevel = false;
	let printingNegated = false;
	const suggestable = [...knownKeys(), ...MODIFIER_KEYS].filter((k) => !k.startsWith('__'));

	// costo stimato dei predicati: and e or valutano prima i figli più economici
	const costs = new WeakMap<Predicate, number>();
	const costOf = (pred: Predicate) => costs.get(pred) ?? 1;
	const withCost = (pred: Predicate, cost: number) => (costs.set(pred, cost), pred);

	const warn = (node: Node, d: Diagnostic): null => {
		warnings.push({ ...d, start: node.span.start, end: node.span.end });
		return null;
	};

	/** Applica un modificatore globale; restituisce sempre null (nessun filtro). */
	function modifier(node: Extract<Node, { kind: 'term' }>, key: string): null {
		if (node.op !== ':' && node.op !== '=')
			return warn(node, diagnostic('invalid_operator', { key }));
		const value = node.value.raw.toLowerCase();
		switch (key) {
			case 'order':
				if ((ORDER_KEYS as readonly string[]).includes(value)) options.order = value as OrderKey;
				else
					warn(
						node,
						diagnostic('invalid_order', { value: node.value.raw, values: ORDER_KEYS.join(', ') })
					);
				break;
			case 'dir':
				if (value === 'asc' || value === 'desc') options.dir = value;
				else warn(node, diagnostic('invalid_dir', { value: node.value.raw, values: 'asc, desc' }));
				break;
			case 'unique':
				if (value === 'cards' || value === 'prints') options.unique = value;
				else
					warn(
						node,
						diagnostic('invalid_unique', { value: node.value.raw, values: 'cards, prints' })
					);
				break;
			default:
				if (value === 'extras') options.includeExtras = true;
				else warn(node, diagnostic('invalid_include', { value: node.value.raw, values: 'extras' }));
		}
		return null;
	}

	function leaf(
		node: Node,
		key: string,
		op: Op,
		value: Value,
		negated: boolean,
		internal = false
	): Predicate | null {
		if (value.raw === '') return warn(node, diagnostic('empty_value', {}));
		// Le chiavi interne (`__name`, `__exact`) non sono digitabili dall'utente.
		const def = key.startsWith('__') && !internal ? undefined : findOperator(key);
		if (!def) {
			const suggestion = suggestKey(key, suggestable);
			return warn(
				node,
				suggestion
					? diagnostic('unknown_key_suggestion', { key, suggestion })
					: diagnostic('unknown_key', { key })
			);
		}
		const out = def.compile(op, value);
		if (typeof out !== 'function') return warn(node, out.warning);
		if (def.printing) {
			printingLevel = true;
			if (negated || op === '!=') printingNegated = true;
		}
		if (def.revealsExtras?.(value.raw)) options.includeExtras = true;
		return withCost(out, def.cost ?? (def.printing ? 4 : 1));
	}

	function visit(node: Node, negated: boolean): Predicate | null {
		switch (node.kind) {
			case 'and':
			case 'or': {
				const children = node.children
					.map((c) => visit(c, negated))
					.filter((c): c is Predicate => c !== null);
				if (children.length === 0) return null;
				children.sort((a, b) => costOf(a) - costOf(b));
				const cost = children.reduce((sum, c) => sum + costOf(c), 0);
				if (node.kind === 'and')
					return withCost((card, p) => children.every((c) => c(card, p)), cost);
				return withCost((card, p) => children.some((c) => c(card, p)), cost);
			}
			case 'not': {
				const child = visit(node.child, true);
				return child && withCost((card, p) => !child(card, p), costOf(child));
			}
			case 'exact':
				return leaf(node, '__exact', ':', { type: 'string', raw: node.value }, negated, true);
			case 'term': {
				if (node.key === null) {
					const out = leaf(node, '__name', node.op, node.value, negated, true);
					if (out && !negated) nameTerms.push(normalize(node.value.raw));
					return out;
				}
				const key = node.key.toLowerCase();
				if (MODIFIER_KEYS.includes(key)) return modifier(node, key);
				return leaf(node, key, node.op, node.value, negated);
			}
		}
	}

	const root = ast ? visit(ast, false) : null;
	const filter: Predicate = root ?? (() => true);
	const predicate: Predicate = (card, p) =>
		(options.includeExtras || !card.isExtra) && filter(card, p);

	return {
		query: {
			predicate,
			...options,
			nameTerms,
			printingLevel,
			cardPrefilter: printingLevel && !printingNegated,
			isEmpty: ast === null
		},
		warnings
	};
}
