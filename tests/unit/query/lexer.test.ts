import { describe, expect, it } from 'vitest';
import { tokenize } from '#lib/query/lexer';
import { parse } from '#lib/query/parser';

const NASTY = [
	'',
	' ',
	'\t\n',
	'"',
	'/',
	'\\',
	'((',
	'))',
	')(',
	'-',
	'--',
	'-)',
	'!',
	'!!',
	'a:',
	':',
	'<=',
	'!=',
	'"\\',
	'/\\',
	'o:"a\\"',
	'c:r  -(t:land or "x y") !bolt o:/a+/ (',
	'\t t:elf\tor\n(x',
	'💥 o:"🔥" -(🐉 or ⚡)',
	'a\u{1F600}:b',
	'or or or',
	'and and',
	'a or (b or) and',
	'(((((a)))))',
	'a)b(c'
];

// PRNG deterministico (mulberry32).
function mulberry32(seed: number) {
	let a = seed;
	return () => {
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const PIECES = [
	'(',
	')',
	'-',
	'!',
	'"',
	'/',
	'\\',
	':',
	'=',
	'!=',
	'<',
	'<=',
	'>',
	'>=',
	' ',
	'\t',
	'\n',
	'or',
	'OR',
	'and',
	'AND',
	't',
	'c',
	'mv',
	'o',
	'abc',
	'3',
	'+1/+1',
	"bolt's",
	'💥',
	'🐉',
	'\u{1F600}'
];

function randomInput(rand: () => number): string {
	const len = Math.floor(rand() * 14);
	let s = '';
	for (let i = 0; i < len; i++) s += PIECES[Math.floor(rand() * PIECES.length)];
	return s;
}

function checkCoverage(input: string) {
	const tokens = tokenize(input);
	let cursor = 0;
	for (const t of tokens) {
		expect(t.end, input).toBeGreaterThan(t.start);
		expect(t.start, input).toBeGreaterThanOrEqual(cursor);
		expect(input.slice(cursor, t.start).trim(), input).toBe('');
		expect(input.slice(t.start, t.end), input).toBe(t.text);
		cursor = t.end;
	}
	expect(input.slice(cursor).trim(), input).toBe('');
	const result = parse(input);
	expect(typeof result.ok, input).toBe('boolean');
}

const types = (s: string) => tokenize(s).map((t) => t.type);

describe('tokenize', () => {
	it('riconosce chiave, operatore e valore', () => {
		expect(types('t:elf')).toEqual(['key', 'op', 'word']);
		expect(types('mv>=3')).toEqual(['key', 'op', 'word']);
		expect(types('c!=r')).toEqual(['key', 'op', 'word']);
	});

	it('segna come errore le parti non chiuse', () => {
		expect(types('t:elf (')).toEqual(['key', 'op', 'word', 'error']);
		expect(types('o:"draw')).toEqual(['key', 'op', 'error']);
		expect(types('o:/abc')).toEqual(['key', 'op', 'error']);
		expect(types('a )')).toEqual(['word', 'error']);
		expect(types('-')).toEqual(['error']);
	});

	it('distingue parentesi, negazione, bang e or', () => {
		expect(types('-(a OR b)')).toEqual(['neg', 'lparen', 'word', 'or', 'word', 'rparen']);
		expect(types('!"Lightning Bolt"')).toEqual(['bang', 'string']);
		expect(types('!bolt')).toEqual(['bang', 'word']);
	});

	it('legge parole con caratteri speciali come parole', () => {
		expect(types("bolt's")).toEqual(['word']);
		expect(types('+1/+1')).toEqual(['word']);
		expect(types('foo-bar')).toEqual(['word']);
		expect(types('o:+1/+1')).toEqual(['key', 'op', 'word']);
		expect(types('t:or')).toEqual(['key', 'op', 'word']);
	});

	it('riconosce stringhe con virgolette escape e regex con slash escape', () => {
		const s = tokenize('o:"say \\"hi\\""');
		expect(s.map((t) => t.type)).toEqual(['key', 'op', 'string']);
		expect(s[2].text).toBe('"say \\"hi\\""');
		const r = tokenize('o:/a\\/b/');
		expect(r.map((t) => t.type)).toEqual(['key', 'op', 'regex']);
	});

	it('segna come errore la parentesi non chiusa con la sua posizione', () => {
		const tokens = tokenize('t:elf (');
		expect(tokens[3]).toMatchObject({ type: 'error', start: 6, end: 7, text: '(' });
	});

	it("i token coprono esattamente il testo non vuoto, nell'ordine", () => {
		for (const input of NASTY) checkCoverage(input);
	});

	it('proprietà di copertura su input casuali (seed fisso)', () => {
		const rand = mulberry32(0xc0ffee);
		for (let n = 0; n < 4000; n++) checkCoverage(randomInput(rand));
	});

	it('non lancia mai', () => {
		for (const s of NASTY) {
			expect(() => tokenize(s)).not.toThrow();
			expect(() => parse(s)).not.toThrow();
		}
	});
});
