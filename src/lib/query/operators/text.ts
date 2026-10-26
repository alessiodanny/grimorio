import { RE2JS } from 're2js';
import type { Op, Value } from '../ast';
import { normalize } from '../normalize';
import { isEnglishTypeTerm } from '../type-words';
import type { CompileOutput, IndexedCard, IndexedPrinting, Predicate } from '../types';
import { registerOperator } from './index';

const MAX_REGEX_LENGTH = 200;

/** Lingua in cui il termine (già normalizzato) corrisponde al nome della carta: 'en', la lingua localizzata, o null. */
export function nameMatchLang(card: IndexedCard, termNorm: string): string | null {
	if (card.nameNorm.includes(termNorm)) return 'en';
	for (const face of card.faces) if (face.nameNorm.includes(termNorm)) return 'en';
	for (const flavor of card.flavorNamesNorm) if (flavor.includes(termNorm)) return 'en';
	for (const l of card.localized) if (l.nameNorm.includes(termNorm)) return l.lang;
	return null;
}

/** `:` e `=` usano il predicato, `!=` lo nega, gli altri operatori sono un warning. */
export function withOp(op: Op, key: string, build: () => CompileOutput): CompileOutput {
	if (op !== ':' && op !== '=' && op !== '!=')
		return { warning: `Operatore non valido per ${key}` };
	const out = build();
	if (typeof out !== 'function' || op !== '!=') return out;
	return (card, p) => !out(card, p);
}

function noRegex(key: string, value: Value): { warning: string } | null {
	return value.type === 'regex' ? { warning: `Regex non supportata per ${key}` } : null;
}

registerOperator({
	keys: ['__name'],
	compile: (op, value) =>
		withOp(op, '__name', () => {
			const term = normalize(value.raw);
			return (card) => nameMatchLang(card, term) !== null;
		})
});

registerOperator({
	keys: ['__exact'],
	compile: (op, value) =>
		withOp(op, '__exact', () => {
			const term = normalize(value.raw);
			return (card) => {
				if (card.nameNorm === term) return true;
				for (const face of card.faces) if (face.nameNorm === term) return true;
				if (card.flavorNamesNorm.includes(term)) return true;
				for (const l of card.localized) if (l.nameNorm === term) return true;
				return false;
			};
		})
});

registerOperator({
	keys: ['t', 'type'],
	compile: (op, value) =>
		withOp(op, 't', () => {
			const bad = noRegex('t', value);
			if (bad) return bad;
			const term = normalize(value.raw);
			const englishOnly = isEnglishTypeTerm(term);
			return (card) => {
				if (card.typeNorm.includes(term)) return true;
				if (englishOnly) return false;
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

function compileRegex(raw: string): Predicate | { warning: string } {
	if (raw.length > MAX_REGEX_LENGTH) {
		return { warning: `Regex troppo lunga (massimo ${MAX_REGEX_LENGTH} caratteri)` };
	}
	let re: RE2JS;
	try {
		re = RE2JS.compile(raw, RE2JS.CASE_INSENSITIVE | RE2JS.MULTILINE);
	} catch {
		return { warning: 'Regex non valida' };
	}
	const test = (text: string) => re.matcher(text).find();
	return (card) => {
		for (const face of card.faces) if (test(face.textNorm)) return true;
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
		return (card) => {
			if (card.textNorm.includes(term)) return true;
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
	return (card) => {
		for (const face of card.faces) {
			if (matchesName(face.textNorm, face.nameNorm) || selfRef.test(face.textNorm)) return true;
		}
		for (const l of card.localized) if (matchesName(l.textNorm, l.nameNorm)) return true;
		return false;
	};
}

registerOperator({
	keys: ['o', 'oracle'],
	compile: (op, value) =>
		withOp(op, 'o', () =>
			value.type === 'regex' ? compileRegex(value.raw) : compileOracleText(value.raw)
		)
});
