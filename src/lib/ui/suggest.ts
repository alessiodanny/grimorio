import { COLOR_NAMES } from '#lib/query/colors.ts';
import { MODIFIER_KEYS, ORDER_KEYS } from '#lib/query/compile.ts';
import { tokenize } from '#lib/query/lexer.ts';
import { IS_VALUES } from '#lib/query/operators/is.ts';
import { knownKeys } from '#lib/query/operators/index.ts';
import { RARITIES } from '#lib/query/operators/printing.ts';
import '#lib/query/operators/all.ts';

export type SuggestKind = 'key' | 'value' | 'name';
export type SuggestResult = {
	/** `key`: voci come `type:`; `value`: valori noti; `name`: testo semplice (i nomi arrivano dal server). */
	kind: SuggestKind | null;
	items: string[];
	/** Parte della query che la scelta sostituisce. */
	replaceStart: number;
	replaceEnd: number;
};

export const MAX_ITEMS = 10;

/** I formati di cui i dati hanno la legalità. */
export const FORMATS = [
	'standard',
	'pioneer',
	'modern',
	'legacy',
	'vintage',
	'commander',
	'pauper',
	'brawl',
	'historic',
	'timeless',
	'alchemy',
	'explorer',
	'penny',
	'oathbreaker',
	'duel',
	'premodern',
	'oldschool',
	'predh',
	'standardbrawl',
	'paupercommander',
	'future',
	'gladiator'
];

const unique = (list: string[]) => [...new Set(list)];

const COLOR_VALUES = unique(['w', 'u', 'b', 'r', 'g', ...COLOR_NAMES]);
const RARITY_VALUES = Object.keys(RARITIES).filter((name) => name.length > 1);

/** Valori ammessi per chiave (anche per il prompt della ricerca in linguaggio naturale). */
export const KEY_VALUES: Record<string, readonly string[]> = {
	f: FORMATS,
	format: FORMATS,
	legal: FORMATS,
	banned: FORMATS,
	restricted: FORMATS,
	r: RARITY_VALUES,
	rarity: RARITY_VALUES,
	c: COLOR_VALUES,
	color: COLOR_VALUES,
	id: COLOR_VALUES,
	identity: COLOR_VALUES,
	is: IS_VALUES,
	order: ORDER_KEYS,
	dir: ['asc', 'desc'],
	unique: ['cards', 'prints'],
	include: ['extras']
};

/** Come nella barra: testo semplice, senza sintassi, di cui cercare il nome. */
const PLAIN_NAME = /^[^:=<>()"!/-][^:=<>()"!/]*$/;
const MIN_NAME_LENGTH = 2;

const NONE: SuggestResult = { kind: null, items: [], replaceStart: 0, replaceEnd: 0 };

function keyItems(typed: string): string[] {
	const keys = unique([...knownKeys(), ...MODIFIER_KEYS]).filter(
		(key) => !key.startsWith('__') && key.startsWith(typed)
	);
	keys.sort((a, b) => a.length - b.length);
	return keys.slice(0, MAX_ITEMS).map((key) => `${key}:`);
}

function valueItems(key: string, typed: string): string[] {
	const all = KEY_VALUES[key];
	if (!all) return [];
	if (typed === '') return all.slice(0, MAX_ITEMS);
	const prefix = all.filter((v) => v.startsWith(typed));
	const inside =
		typed.length >= 2 ? all.filter((v) => !v.startsWith(typed) && v.includes(typed)) : [];
	return [...prefix, ...inside].filter((v) => v !== typed).slice(0, MAX_ITEMS);
}

/** Suggerimento di chiave o valore per la parola sotto il caret; null se non c'è un contesto. */
function contextual(q: string, caret: number): SuggestResult | null {
	const tokens = tokenize(q);
	const i = tokens.findIndex((t) => t.start < caret && caret <= t.end);
	const token = tokens[i];
	if (!token) return null;

	const valueFor = (op: number, start: number, end: number): SuggestResult | null => {
		const key = tokens[op - 1];
		if (!key || key.type !== 'key' || key.end !== tokens[op].start) return null;
		const typed = q.slice(start, caret).toLowerCase();
		return {
			kind: 'value',
			items: valueItems(key.text.toLowerCase(), typed),
			replaceStart: start,
			replaceEnd: end
		};
	};

	// Caret subito dopo l'operatore: il valore è la parola attaccata, o ancora vuoto.
	if (token.type === 'op') {
		const next = tokens[i + 1];
		const word = next && next.type === 'word' && next.start === token.end ? next : null;
		return valueFor(i, token.end, word ? word.end : token.end);
	}
	if (token.type !== 'word' && token.type !== 'or') return null;

	const before = tokens[i - 1];
	if (before && before.end === token.start) {
		if (before.type === 'op') return valueFor(i - 1, token.start, token.end);
		if (before.type === 'bang') return null;
	}
	if (!/^[a-z]+$/i.test(token.text)) return null;
	const typed = q.slice(token.start, caret).toLowerCase();
	return { kind: 'key', items: keyItems(typed), replaceStart: token.start, replaceEnd: token.end };
}

/**
 * Cosa suggerire con il caret in `caret`: le chiavi per una parola ancora senza operatore, i
 * valori noti dentro `chiave:valore`, i nomi di carta se la barra contiene solo testo semplice.
 * Niente dentro stringhe e regex. Lavora solo sul testo, senza rete.
 */
export function suggestAt(q: string, caret: number): SuggestResult {
	const found = contextual(q, caret);
	if (found?.kind === 'value') return found;

	const text = q.trim();
	const plain = text.length >= MIN_NAME_LENGTH && PLAIN_NAME.test(text);
	// In una frase di più parole si sta scrivendo un nome, non una chiave.
	const phrase = plain && /\s/.test(text);
	if (found && found.items.length > 0 && !phrase) return found;
	if (plain) return { kind: 'name', items: [], replaceStart: 0, replaceEnd: q.length };
	return NONE;
}
