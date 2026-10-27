import { ORDER_KEYS } from '#lib/query/compile.ts';
import { tokenize } from '#lib/query/lexer.ts';
import { IS_VALUES } from '#lib/query/operators/is.ts';
import { RARITIES } from '#lib/query/operators/printing.ts';
import { parse } from '#lib/query/parser.ts';
import type { Node, Token } from '#lib/query/ast.ts';
import { removeRange } from './pips.ts';
import { FORMATS } from './suggest.ts';

/** Ciò che il pannello dei filtri sa leggere e scrivere nella query. */
export type FilterState = {
	/** Un termine `t:` per tipo (tutti devono valere). */
	types: string[];
	mvOp: '=' | '<=' | '>=' | null;
	mv: number | null;
	/** Più rarità → un solo gruppo `(r:a or r:b)`. */
	rarity: string[];
	format: string | null;
	is: string[];
	order: string | null;
	dir: 'asc' | 'desc' | null;
};

export const EMPTY_FILTERS: FilterState = {
	types: [],
	mvOp: null,
	mv: null,
	rarity: [],
	format: null,
	is: [],
	order: null,
	dir: null
};

/** I tipi che il pannello offre; gli altri `t:` scritti a mano restano com'erano. */
export const FILTER_TYPES: readonly string[] = [
	'artifact',
	'creature',
	'enchantment',
	'instant',
	'land',
	'planeswalker',
	'sorcery',
	'battle',
	'legendary'
];
export const FILTER_MV_OPS = ['=', '<=', '>='] as const;
/** Nomi delle rarità, dalla più comune. */
export const FILTER_RARITIES: readonly string[] = Object.entries(RARITIES)
	.filter(([name]) => name.length > 1)
	.sort((a, b) => a[1] - b[1])
	.map(([name]) => name);
export const FILTER_FORMATS: readonly string[] = FORMATS;
export const FILTER_IS: readonly string[] = IS_VALUES;
export const FILTER_ORDERS: readonly string[] = ORDER_KEYS;

const RARITY_BY_NAME = new Map<string, string>(
	Object.entries(RARITIES).map(([name, rank]) => [name, FILTER_RARITIES[rank]])
);

const TYPE_KEYS = new Set(['t', 'type']);
const MV_KEYS = new Set(['mv', 'cmc', 'manavalue']);
const RARITY_KEYS = new Set(['r', 'rarity']);
const FORMAT_KEYS = new Set(['f', 'format', 'legal']);

type Term = Extract<Node, { kind: 'term' }>;
type Group = 'types' | 'mv' | 'rarity' | 'format' | 'is' | 'sort';
/** Un termine (o gruppo di rarità) di primo livello che il pannello gestisce. */
type Managed = {
	group: Group;
	/** Intervallo da togliere, parentesi del gruppo comprese. */
	start: number;
	end: number;
	/** Aggiunge ciò che dice questo termine allo stato (per i valori singoli vale il primo). */
	read: (state: FilterState, seen: Set<string>) => void;
};

const isValueOp = (term: Term) => term.op === ':' || term.op === '=';

function readRarity(term: Term): string | null {
	if (!RARITY_KEYS.has(term.key?.toLowerCase() ?? '') || !isValueOp(term)) return null;
	if (term.value.type !== 'word') return null;
	return RARITY_BY_NAME.get(term.value.raw.toLowerCase()) ?? null;
}

function manageTerm(term: Term): Managed | null {
	const key = term.key?.toLowerCase();
	if (!key || term.value.type !== 'word') return null;
	const raw = term.value.raw.toLowerCase();
	const base = { start: term.span.start, end: term.span.end };

	if (TYPE_KEYS.has(key) && isValueOp(term) && FILTER_TYPES.includes(raw)) {
		return {
			...base,
			group: 'types',
			read: (state) => {
				if (!state.types.includes(raw)) state.types.push(raw);
			}
		};
	}
	if (MV_KEYS.has(key) && /^\d{1,3}$/.test(raw)) {
		const op = term.op === ':' ? '=' : term.op;
		if (op !== '=' && op !== '<=' && op !== '>=') return null;
		return {
			...base,
			group: 'mv',
			read: (state, seen) => {
				if (seen.has('mv')) return;
				seen.add('mv');
				state.mvOp = op;
				state.mv = Number(raw);
			}
		};
	}
	const rarity = readRarity(term);
	if (rarity) {
		return {
			...base,
			group: 'rarity',
			read: (state, seen) => {
				if (seen.has('rarity')) return;
				seen.add('rarity');
				state.rarity = [rarity];
			}
		};
	}
	if (FORMAT_KEYS.has(key) && isValueOp(term) && FILTER_FORMATS.includes(raw)) {
		return {
			...base,
			group: 'format',
			read: (state, seen) => {
				if (seen.has('format')) return;
				seen.add('format');
				state.format = raw;
			}
		};
	}
	if (key === 'is' && isValueOp(term) && FILTER_IS.includes(raw)) {
		return {
			...base,
			group: 'is',
			read: (state) => {
				if (!state.is.includes(raw)) state.is.push(raw);
			}
		};
	}
	if (key === 'order' && isValueOp(term) && FILTER_ORDERS.includes(raw)) {
		return {
			...base,
			group: 'sort',
			read: (state, seen) => {
				if (seen.has('order')) return;
				seen.add('order');
				state.order = raw;
			}
		};
	}
	if (key === 'dir' && isValueOp(term) && (raw === 'asc' || raw === 'desc')) {
		return {
			...base,
			group: 'sort',
			read: (state, seen) => {
				if (seen.has('dir')) return;
				seen.add('dir');
				state.dir = raw;
			}
		};
	}
	return null;
}

/** Le parentesi che avvolgono esattamente `node` (da `(` a `)`), se ci sono. */
function enclosingParens(tokens: Token[], node: Node): { start: number; end: number } | null {
	const first = tokens.findIndex((token) => token.start >= node.span.start);
	if (first < 1 || tokens[first - 1].type !== 'lparen') return null;
	let depth = 0;
	for (let i = first - 1; i < tokens.length; i++) {
		if (tokens[i].type === 'lparen') depth++;
		else if (tokens[i].type === 'rparen' && --depth === 0) {
			const last = tokens[i - 1];
			if (last.end !== node.span.end) return null;
			return { start: tokens[first - 1].start, end: tokens[i].end };
		}
	}
	return null;
}

/** Il gruppo `(r:a or r:b)`, riconosciuto solo se le sue parentesi sono le uniche attorno. */
function manageRarityGroup(tokens: Token[], node: Extract<Node, { kind: 'or' }>): Managed | null {
	const rarities: string[] = [];
	for (const child of node.children) {
		const rarity = child.kind === 'term' ? readRarity(child) : null;
		if (!rarity) return null;
		rarities.push(rarity);
	}
	const parens = enclosingParens(tokens, node);
	if (!parens) return null;
	// Un'altra parentesi attorno (`((r:a or r:b))`) o un `or` più in alto: non è un gruppo di primo livello.
	const outer = tokens.filter((t) => t.type === 'lparen' && t.start < parens.start).length;
	const closed = tokens.filter((t) => t.type === 'rparen' && t.end <= parens.start).length;
	if (outer !== closed) return null;
	return {
		group: 'rarity',
		...parens,
		read: (state, seen) => {
			if (seen.has('rarity')) return;
			seen.add('rarity');
			state.rarity = [...new Set(rarities)];
		}
	};
}

/** I termini di primo livello che il pannello gestisce, nell'ordine in cui compaiono. */
function manageTopLevel(q: string, ast: Node | null) {
	const tokens = tokenize(q);
	const managed: Managed[] = [];
	if (!ast) return { managed, tokens };
	const candidates = ast.kind === 'and' ? ast.children : [ast];
	for (const node of candidates) {
		let item: Managed | null = null;
		if (node.kind === 'term') {
			// Un termine tra parentesi (`(t:elf)`) è già un gruppo: non è primo livello.
			const depth =
				tokens.filter((t) => t.type === 'lparen' && t.start < node.span.start).length -
				tokens.filter((t) => t.type === 'rparen' && t.end <= node.span.start).length;
			if (depth === 0) item = manageTerm(node);
		} else if (node.kind === 'or') {
			item = manageRarityGroup(tokens, node);
		}
		if (item) managed.push(item);
	}
	return { managed, tokens };
}

function stateOf(managed: Managed[]): FilterState {
	const state: FilterState = { ...EMPTY_FILTERS, types: [], rarity: [], is: [] };
	const seen = new Set<string>();
	for (const item of managed) item.read(state, seen);
	return state;
}

/** Estrae dalla query i termini di primo livello che il pannello gestisce; con un errore di sintassi, lo stato vuoto. */
export function readFilters(q: string): FilterState {
	const parsed = parse(q);
	if (!parsed.ok) return { ...EMPTY_FILTERS, types: [], rarity: [], is: [] };
	return stateOf(manageTopLevel(q, parsed.ast).managed);
}

/** I termini che scrive lo stato per ogni gruppo. */
function termsOf(state: FilterState): Record<Group, string[]> {
	const sort: string[] = [];
	if (state.order) {
		sort.push(`order:${state.order}`);
		if (state.dir) sort.push(`dir:${state.dir}`);
	}
	return {
		types: state.types.map((type) => `t:${type}`),
		mv: state.mv === null ? [] : [`mv${state.mvOp ?? '='}${state.mv}`],
		rarity:
			state.rarity.length === 0
				? []
				: [
						state.rarity.length === 1
							? `r:${state.rarity[0]}`
							: `(${state.rarity.map((r) => `r:${r}`).join(' or ')})`
					],
		format: state.format ? [`f:${state.format}`] : [],
		is: state.is.map((value) => `is:${value}`),
		sort
	};
}

const GROUPS: Group[] = ['types', 'mv', 'rarity', 'format', 'is', 'sort'];

/** Lo stato come lo scrive la query: `dir` solo con `order`, `mv` sempre con il suo operatore. */
function canonical(state: FilterState): FilterState {
	return {
		...state,
		mvOp: state.mv === null ? null : (state.mvOp ?? '='),
		dir: state.order ? state.dir : null
	};
}

const SLICES: Record<Group, (state: FilterState) => unknown> = {
	types: (s) => s.types,
	mv: (s) => [s.mvOp, s.mv],
	rarity: (s) => s.rarity,
	format: (s) => s.format,
	is: (s) => s.is,
	sort: (s) => [s.order, s.dir]
};

/**
 * Riscrive solo i termini che il pannello gestisce: i gruppi che non cambiano restano dove sono,
 * quelli cambiati si tolgono e si riscrivono in fondo (tipi, mv, rarità, formato, is, order, dir).
 * Il resto della query non si tocca; con un errore di sintassi la query torna com'era.
 */
export function applyFilters(q: string, state: FilterState): string {
	const parsed = parse(q);
	if (!parsed.ok) return q;
	const { managed, tokens } = manageTopLevel(q, parsed.ast);
	const wanted = canonical(state);
	const current = stateOf(managed);

	const changed = GROUPS.filter(
		(g) => JSON.stringify(SLICES[g](wanted)) !== JSON.stringify(SLICES[g](current))
	);
	if (changed.length === 0) return q;

	let result = q;
	const removals = managed
		.filter((item) => changed.includes(item.group))
		.sort((a, b) => b.start - a.start);
	for (const item of removals) result = removeRange(result, item.start, item.end);

	const terms = termsOf(wanted);
	const added = changed.flatMap((g) => terms[g]);
	if (added.length === 0) return result;

	// `a or b` alla radice, con un termine in coda, cambierebbe senso (l'AND lega più dell'OR).
	const root = parsed.ast;
	if (root?.kind === 'or' && !enclosingParens(tokens, root)) {
		result = `(${result.trim()})`;
	}
	return [result.trim(), ...added].filter(Boolean).join(' ');
}
