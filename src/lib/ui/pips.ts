import { B, G, R, U, W, parseColorValue } from '#lib/query/colors.ts';
import { tokenize } from '#lib/query/lexer.ts';

export type Pip = 'w' | 'u' | 'b' | 'r' | 'g' | 'c' | 'm';

/** Ordine canonico dei colori nel valore di `c:`. */
const ORDER: Pip[] = ['w', 'u', 'b', 'r', 'g'];
const BIT: Record<string, number> = { w: W, u: U, b: B, r: R, g: G };

type ColorTerm = {
	/** Inizio della chiave. */
	start: number;
	/** Fine del termine (fine del valore, o dell'operatore se il valore manca). */
	end: number;
	/** Dove sta il valore (vuoto se manca: `start === end`). */
	valueStart: number;
	valueEnd: number;
	value: string;
};

/** Il primo termine `c:`/`color:` non negato, con valore a parola (o ancora senza valore). */
function findColorTerm(q: string): ColorTerm | null {
	const tokens = tokenize(q);
	for (let i = 0; i < tokens.length; i++) {
		const key = tokens[i];
		const op = tokens[i + 1];
		if (key.type !== 'key' || !op || op.type !== 'op' || op.text !== ':') continue;
		const keyName = key.text.toLowerCase();
		if (keyName !== 'c' && keyName !== 'color') continue;
		const before = tokens[i - 1];
		if (before && before.type === 'neg' && before.end === key.start) continue;
		const value = tokens[i + 2];
		if (value && value.start === op.end) {
			if (value.type !== 'word') continue;
			return {
				start: key.start,
				end: value.end,
				valueStart: value.start,
				valueEnd: value.end,
				value: value.text
			};
		}
		return { start: key.start, end: op.end, valueStart: op.end, valueEnd: op.end, value: '' };
	}
	return null;
}

/** `c`, `m` oppure le lettere dei colori presenti (vuoto se il valore manca o non è valido). */
function readValue(value: string): Set<Pip> {
	const parsed = parseColorValue(value);
	if (!parsed) return new Set();
	if (parsed.kind === 'colorless') return new Set<Pip>(['c']);
	if (parsed.kind === 'multicolor') return new Set<Pip>(['m']);
	return new Set(ORDER.filter((letter) => parsed.mask & BIT[letter]));
}

/** Quali pallini mana sono accesi, leggendo il primo termine `c:` non negato. */
export function activePips(q: string): Set<string> {
	const term = findColorTerm(q);
	return term ? readValue(term.value) : new Set();
}

function replaceValue(q: string, term: ColorTerm, value: string): string {
	return q.slice(0, term.valueStart) + value + q.slice(term.valueEnd);
}

/** Toglie `[start, end)` dalla query e ripulisce gli spazi (e le parentesi) rimasti attorno. */
export function removeRange(q: string, start: number, end: number): string {
	let before = q.slice(0, start);
	let after = q.slice(end);
	if (/^\s/.test(after) && (before === '' || /(\s|\()$/.test(before))) after = after.trimStart();
	if (/\s$/.test(before) && (after === '' || after.startsWith(')'))) before = before.trimEnd();
	return before + after;
}

/**
 * Accende o spegne un pallino: modifica il primo termine `c:` non negato della query,
 * o ne aggiunge uno in fondo. `c` e `m` sostituiscono i colori; cliccati di nuovo tolgono il termine.
 */
export function togglePip(q: string, pip: Pip): string {
	const term = findColorTerm(q);
	if (!term) return `${q.trimEnd()} c:${pip}`.trimStart();

	const current = readValue(term.value);
	let next: Pip[];
	if (pip === 'c' || pip === 'm') {
		next = current.has(pip) ? [] : [pip];
	} else if (current.has('c') || current.has('m')) {
		next = [pip];
	} else {
		const letters = new Set(current);
		if (!letters.delete(pip)) letters.add(pip);
		next = ORDER.filter((letter) => letters.has(letter));
	}
	return next.length === 0
		? removeRange(q, term.start, term.end)
		: replaceValue(q, term, next.join(''));
}
