import type { Op } from '../ast';
import type { CompileOutput, IndexedCard, IndexedPrinting, Predicate } from '../types';
import { registerOperator } from './index';
import { invalidValue, numberTest, parseNumber } from './numeric';

/**
 * Livello stampa: con `p` valuta solo quella stampa, senza `p` basta una stampa.
 * `negate` (per `!=`): senza `p` è true solo se nessuna stampa soddisfa `matches`.
 */
function perPrinting(matches: (p: IndexedPrinting) => boolean, negate: boolean): Predicate {
	if (negate) return (card, p) => (p ? !matches(p) : !card.printings.some(matches));
	return (card, p) => (p ? matches(p) : card.printings.some(matches));
}

/** Operatore di confronto d'ordine su un numero della stampa. */
function perPrintingNumber(
	op: Op,
	target: number,
	read: (p: IndexedPrinting) => number
): Predicate {
	const test = numberTest(op === '!=' ? '=' : op, target);
	return perPrinting((p) => test(read(p)), op === '!=');
}

function equalityOnly(key: string, op: Op): { warning: string } | null {
	return op === ':' || op === '=' || op === '!='
		? null
		: { warning: `Operatore non valido per ${key}` };
}

const RARITIES: Record<string, number> = {
	common: 0,
	c: 0,
	uncommon: 1,
	u: 1,
	rare: 2,
	r: 2,
	mythic: 3,
	m: 3,
	special: 4,
	s: 4,
	bonus: 5,
	b: 5
};

registerOperator({
	printing: true,
	keys: ['r', 'rarity'],
	compile: (op, value): CompileOutput => {
		const raw = value.raw.toLowerCase();
		if (!Object.hasOwn(RARITIES, raw)) return invalidValue('r', value.raw);
		return perPrintingNumber(op, RARITIES[raw], (p) => p.rarityRank);
	}
});

registerOperator({
	printing: true,
	keys: ['s', 'set', 'e', 'edition'],
	revealsExtras: () => true,
	compile: (op, value): CompileOutput => {
		const bad = equalityOnly('s', op);
		if (bad) return bad;
		const code = value.raw.toLowerCase();
		return perPrinting((p) => p.set === code, op === '!=');
	}
});

registerOperator({
	printing: true,
	keys: ['year'],
	compile: (op, value): CompileOutput => {
		const n = parseNumber(value.raw);
		if (n === null) return invalidValue('year', value.raw);
		return perPrintingNumber(op, n, (p) => p.year);
	}
});

registerOperator({
	printing: true,
	keys: ['lang'],
	revealsExtras: (raw) => !['en', 'any'].includes(raw.toLowerCase()),
	compile: (op, value): CompileOutput => {
		const bad = equalityOnly('lang', op);
		if (bad) return bad;
		const code = value.raw.toLowerCase();
		if (code === 'any') return op === '!=' ? () => false : () => true;
		return perPrinting((p) => p.lang === code, op === '!=');
	}
});

/**
 * Prezzo della stampa (ultimo snapshot; senza prezzo normale quello foil, poi etched): con `p`
 * quello della stampa, altrimenti basta una stampa (Scryfall); senza prezzo → false, anche con `!=`.
 */
function priceOperator(key: 'eur' | 'usd'): void {
	registerOperator({
		printing: true,
		keys: [key],
		compile: (op, value): CompileOutput => {
			const n = parseNumber(value.raw);
			if (n === null) return invalidValue(key, value.raw);
			const test = numberTest(op, n);
			const matches = (p: IndexedPrinting) => {
				const price = p[key];
				return price !== null && test(price);
			};
			return (card: IndexedCard, p?: IndexedPrinting) =>
				p ? matches(p) : card.printings.some(matches);
		}
	});
}
priceOperator('eur');
priceOperator('usd');
