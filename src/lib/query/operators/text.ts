import { RE2JS } from 're2js';
import type { Op, Value } from '../ast';
import { diagnostic, type Diagnostic } from '../diagnostics';
import { gramsOf, mayContain } from '../grams';
import { normalize } from '../normalize';
import { isEnglishTypeTerm } from '../type-words';
import type { CompileOutput, IndexedCard, IndexedPrinting, Predicate } from '../types';
import { registerOperator } from './index';

const MAX_REGEX_LENGTH = 200;

/** Lingua in cui il termine (già normalizzato) corrisponde al nome della carta: 'en', la lingua localizzata, o null. */
export function nameMatchLang(
	card: IndexedCard,
	termNorm: string,
	grams: Int32Array | null = gramsOf(termNorm)
): string | null {
	if (card.nameNorm.includes(termNorm)) return 'en';
	for (const face of card.faces) if (face.nameNorm.includes(termNorm)) return 'en';
	for (const flavor of card.flavorNamesNorm) if (flavor.includes(termNorm)) return 'en';
	if (!mayContain(card.localizedGrams, grams)) return null;
	for (const l of card.localized) if (l.nameNorm.includes(termNorm)) return l.lang;
	return null;
}

/** `:` e `=` usano il predicato, `!=` lo nega, gli altri operatori sono un warning. */
export function withOp(op: Op, key: string, build: () => CompileOutput): CompileOutput {
	if (op !== ':' && op !== '=' && op !== '!=')
		return { warning: diagnostic('invalid_operator', { key }) };
	const out = build();
	if (typeof out !== 'function' || op !== '!=') return out;
	return (card, p) => !out(card, p);
}

function noRegex(key: string, value: Value): { warning: Diagnostic } | null {
	return value.type === 'regex' ? { warning: diagnostic('regex_not_supported', { key }) } : null;
}

registerOperator({
	keys: ['__name'],
	cost: 3,
	compile: (op, value) =>
		withOp(op, '__name', () => {
			const term = normalize(value.raw);
			const grams = gramsOf(term);
			return (card) => nameMatchLang(card, term, grams) !== null;
		})
});

registerOperator({
	keys: ['__exact'],
	cost: 2,
	compile: (op, value) =>
		withOp(op, '__exact', () => {
			const term = normalize(value.raw);
			const grams = gramsOf(term);
			return (card) => {
				if (card.nameNorm === term) return true;
				for (const face of card.faces) if (face.nameNorm === term) return true;
				if (card.flavorNamesNorm.includes(term)) return true;
				if (!mayContain(card.localizedGrams, grams)) return false;
				for (const l of card.localized) if (l.nameNorm === term) return true;
				return false;
			};
		})
});

registerOperator({
	keys: ['t', 'type'],
	cost: 2,
	compile: (op, value) =>
		withOp(op, 't', () => {
			const bad = noRegex('t', value);
			if (bad) return bad;
			const term = normalize(value.raw);
			const englishOnly = isEnglishTypeTerm(term);
			const grams = gramsOf(term);
			return (card) => {
				if (card.typeNorm.includes(term)) return true;
				if (englishOnly || !mayContain(card.localizedGrams, grams)) return false;
				for (const l of card.localized) if (l.typeNorm.includes(term)) return true;
				return false;
			};
		})
});

registerOperator({
	keys: ['k', 'keyword'],
	compile: (op, value) =>
		withOp(op, 'k', () => {
			const bad = noRegex('k', value);
			if (bad) return bad;
			const term = normalize(value.raw);
			return (card) => card.keywordsNorm.includes(term);
		})
});

registerOperator({
	printing: true,
	keys: ['a', 'artist'],
	cost: 6,
	revealsExtras: () => true,
	compile: (op, value) =>
		withOp(op, 'a', () => {
			const bad = noRegex('a', value);
			if (bad) return bad;
			const term = normalize(value.raw);
			const matches = (p: IndexedPrinting) => p.artistNorm !== null && p.artistNorm.includes(term);
			return (card, p) => (p ? matches(p) : card.printings.some(matches));
		})
});

const MIN_LITERAL = 3;

/**
 * Il testo letterale più lungo (in minuscolo) che ogni corrispondenza della regex deve contenere,
 * o null. Prudente: guarda solo fuori da gruppi e classi, rinuncia con `|` di primo livello e
 * scarta un carattere seguito da `?`, `*` o `{`. Serve a scartare con `includes` i testi che non
 * possono corrispondere, perché RE2JS è lento.
 */
export function requiredLiteral(pattern: string): string | null {
	let depth = 0;
	let inClass = false;
	let run = '';
	let best = '';
	const flush = () => {
		if (run.length > best.length) best = run;
		run = '';
	};
	for (let i = 0; i < pattern.length; i++) {
		const ch = pattern[i];
		if (inClass) {
			if (ch === '\\') i++;
			else if (ch === ']') inClass = false;
			continue;
		}
		if (ch === '\\') {
			const next = pattern[++i];
			if (next === undefined) return null;
			if (/[0-9A-Za-z]/.test(next)) {
				// \b \d \s \w (e maiuscole) sono classi di un carattere; gli altri escape (\x41, \pL,
				// \Q…\E, ottali, \t) hanno un contenuto che non sappiamo leggere: niente prefiltro
				if (!'bBdDsSwW'.includes(next)) return null;
				if (depth === 0) flush();
			} else if (depth === 0) {
				run += next;
			}
			continue;
		}
		if (ch === '[') {
			if (depth === 0) flush();
			inClass = true;
		} else if (ch === '(') {
			if (depth === 0) flush();
			depth++;
		} else if (ch === ')') {
			depth--;
		} else if (depth > 0) {
			continue;
		} else if (ch === '|') {
			return null;
		} else if (ch === '?' || ch === '*' || ch === '{') {
			run = run.slice(0, -1);
			flush();
			if (ch === '{') {
				const close = pattern.indexOf('}', i);
				i = close === -1 ? pattern.length : close;
			}
		} else if ('+.^$}'.includes(ch)) {
			flush();
		} else {
			run += ch;
		}
	}
	flush();
	return best.length >= MIN_LITERAL ? best.toLowerCase() : null;
}

function compileRegex(raw: string): Predicate | { warning: Diagnostic } {
	if (raw.length > MAX_REGEX_LENGTH) {
		return { warning: diagnostic('regex_too_long', { max: String(MAX_REGEX_LENGTH) }) };
	}
	let re: RE2JS;
	try {
		re = RE2JS.compile(raw, RE2JS.CASE_INSENSITIVE | RE2JS.MULTILINE);
	} catch {
		return { warning: diagnostic('invalid_regex', {}) };
	}
	const literal = requiredLiteral(raw);
	const grams = literal ? gramsOf(literal) : null;
	const test = literal
		? (text: string) => text.includes(literal) && re.test(text)
		: (text: string) => re.test(text);
	return (card) => {
		for (const face of card.faces) if (test(face.textNorm)) return true;
		if (!mayContain(card.localizedGrams, grams)) return false;
		for (const l of card.localized) if (test(l.textNorm)) return true;
		return false;
	};
}

/** Nomi con cui l'Oracle moderno indica la carta stessa: "this spell", "this creature", … */
const SELF_NOUNS = [
	'spell',
	'card',
	'permanent',
	'creature',
	'artifact',
	'enchantment',
	'land',
	'planeswalker',
	'battle',
	'aura',
	'equipment',
	'vehicle',
	'spacecraft',
	'saga',
	'class',
	'case',
	'room',
	'token',
	'siege',
	'contraption',
	'attraction'
].join('|');

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function compileOracleText(value: string): Predicate {
	const term = normalize(value);
	if (!term.includes('~')) {
		const grams = gramsOf(term);
		return (card) => {
			if (card.textNorm.includes(term)) return true;
			if (!mayContain(card.localizedGrams, grams)) return false;
			for (const l of card.localized) if (l.textNorm.includes(term)) return true;
			return false;
		};
	}
	const parts = term.split('~');
	const expand = (nameNorm: string) => parts.join(nameNorm);
	// Come Scryfall, ~ è il nome, il nome breve dei leggendari ("Isao") o "this spell/creature/…"
	const selfRef = new RegExp(parts.map(escapeRegExp).join(`this (?:${SELF_NOUNS})`));
	const matchesName = (text: string, nameNorm: string) => {
		if (text.includes(expand(nameNorm))) return true;
		const comma = nameNorm.indexOf(',');
		return comma > 0 && text.includes(expand(nameNorm.slice(0, comma)));
	};
	// prefiltro: il pezzo letterale più lungo deve comparire comunque
	const literal = parts.reduce((a, b) => (b.length > a.length ? b : a));
	const candidate = (text: string) => text.includes(literal);
	const grams = gramsOf(literal);
	return (card) => {
		for (const face of card.faces) {
			if (!candidate(face.textNorm)) continue;
			if (matchesName(face.textNorm, face.nameNorm) || selfRef.test(face.textNorm)) return true;
		}
		if (!mayContain(card.localizedGrams, grams)) return false;
		for (const l of card.localized)
			if (candidate(l.textNorm) && matchesName(l.textNorm, l.nameNorm)) return true;
		return false;
	};
}

registerOperator({
	keys: ['o', 'oracle'],
	cost: 8,
	compile: (op, value) =>
		withOp(op, 'o', () =>
			value.type === 'regex' ? compileRegex(value.raw) : compileOracleText(value.raw)
		)
});
