import type { Op } from '../ast.ts';
import { matchColor, parseColorValue } from '../colors.ts';
import { diagnostic, type Diagnostic } from '../diagnostics.ts';
import type { CardFace, CompileOutput, IndexedCard } from '../types.ts';
import { registerOperator } from './index.ts';

export type NumberTest = (n: number) => boolean;

/** Numero finito (anche decimale) oppure null. */
export function parseNumber(raw: string): number | null {
	if (raw.trim() === '') return null;
	const n = Number(raw);
	return Number.isFinite(n) ? n : null;
}

/** Test del tipo "valore OP target"; `:` e `=` sono uguaglianza. */
export function numberTest(op: Op, target: number): NumberTest {
	switch (op) {
		case ':':
		case '=':
			return (n) => n === target;
		case '!=':
			return (n) => n !== target;
		case '<':
			return (n) => n < target;
		case '<=':
			return (n) => n <= target;
		case '>':
			return (n) => n > target;
		case '>=':
			return (n) => n >= target;
	}
}

export function invalidValue(key: string, raw: string): { warning: Diagnostic } {
	return { warning: diagnostic('invalid_value', { key, value: raw }) };
}

/** Statistica di faccia: basta una faccia (Avacyn // Avacyn, the Purifier è pow>=6). */
function numericOperator(keys: string[], read: (face: CardFace) => number | null): void {
	const key = keys[0];
	registerOperator({
		keys,
		compile: (op, value): CompileOutput => {
			const n = parseNumber(value.raw);
			if (n === null) return invalidValue(key, value.raw);
			const test = numberTest(op, n);
			return (card) => {
				for (const face of card.faces) {
					const v = read(face);
					if (v !== null && test(v)) return true;
				}
				return false;
			};
		}
	});
}

registerOperator({
	keys: ['mv', 'cmc', 'manavalue'],
	compile: (op, value): CompileOutput => {
		const raw = value.raw.toLowerCase();
		if (raw === 'even' || raw === 'odd') {
			if (op !== ':' && op !== '=')
				return { warning: diagnostic('invalid_operator', { key: 'mv' }) };
			const remainder = raw === 'even' ? 0 : 1;
			return (card) => card.cmc % 2 === remainder;
		}
		const n = parseNumber(value.raw);
		if (n === null) return invalidValue('mv', value.raw);
		const test = numberTest(op, n);
		return (card) => test(card.cmc);
	}
});

numericOperator(['pow', 'power'], (face) => face.power);
numericOperator(['tou', 'toughness'], (face) => face.toughness);
numericOperator(['loy', 'loyalty'], (face) => face.loyalty);

registerOperator({
	keys: ['c', 'color'],
	compile: (op, value): CompileOutput => {
		const v = parseColorValue(value.raw);
		if (!v) return invalidValue('c', value.raw);
		// per faccia: Archangel Avacyn (W // R) è c=w e c=r, non c=wr
		return (card) => card.faces.some((face) => matchColor(face.colorMask, op, v, '>='));
	}
});

registerOperator({
	keys: ['id', 'identity'],
	compile: (op, value): CompileOutput => {
		const v = parseColorValue(value.raw);
		if (!v) return invalidValue('id', value.raw);
		return (card) => matchColor(card.identityMask, op, v, '<=');
	}
});

/** Simboli di mana (maiuscoli, senza graffe) con il loro numero, oppure null se il testo non è valido. */
export function parseManaSymbols(raw: string): Map<string, number> | null {
	const counts = new Map<string, number>();
	const add = (symbol: string) => counts.set(symbol, (counts.get(symbol) ?? 0) + 1);
	let i = 0;
	while (i < raw.length) {
		const ch = raw[i];
		if (ch === '{') {
			const end = raw.indexOf('}', i);
			if (end === -1) return null;
			const symbol = raw.slice(i + 1, end).toUpperCase();
			if (!/^[0-9A-Z]+(\/[0-9A-Z]+)*$/.test(symbol)) return null;
			add(symbol);
			i = end + 1;
		} else if (/[0-9]/.test(ch)) {
			let j = i;
			while (j < raw.length && /[0-9]/.test(raw[j])) j++;
			add(raw.slice(i, j));
			i = j;
		} else if (/[a-zA-Z]/.test(ch)) {
			add(ch.toUpperCase());
			i++;
		} else {
			return null;
		}
	}
	return counts.size > 0 ? counts : null;
}

registerOperator({
	keys: ['m', 'mana'],
	compile: (op, value): CompileOutput => {
		if (op !== ':' && op !== '=' && op !== '!=' && op !== '>=')
			return { warning: diagnostic('invalid_operator', { key: 'm' }) };
		const wanted = parseManaSymbols(value.raw);
		if (!wanted) return invalidValue('m', value.raw);
		const entries = [...wanted];
		const contains = (symbols: Record<string, number>) => {
			for (const [symbol, count] of entries) {
				if (!Object.hasOwn(symbols, symbol) || symbols[symbol] < count) return false;
			}
			return true;
		};
		const exact = (symbols: Record<string, number>) => {
			if (!contains(symbols)) return false;
			for (const symbol of Object.keys(symbols)) {
				if (symbols[symbol] > 0 && !wanted.has(symbol)) return false;
			}
			for (const [symbol, count] of entries) if (symbols[symbol] !== count) return false;
			return true;
		};
		// per faccia: Bonecrusher Giant // Stomp ({2}{R} // {1}{R}) non è m:rr
		const anyFace = (test: (symbols: Record<string, number>) => boolean) => (card: IndexedCard) =>
			card.faces.some((face) => test(face.manaSymbols));
		if (op === ':' || op === '>=') return anyFace(contains);
		const isExact = anyFace(exact);
		return op === '=' ? isExact : (card) => !isExact(card);
	}
});
