import { describe, expect, it } from 'vitest';
import { tokenize } from '#lib/query/lexer';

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

	it('le posizioni coprono esattamente il testo dei token', () => {
		const input = 'c:r  -(t:land or "x y") !bolt o:/a+/ (';
		for (const t of tokenize(input)) {
			expect(input.slice(t.start, t.end)).toBe(t.text);
		}
		const tokens = tokenize('t:elf (');
		expect(tokens[3]).toMatchObject({ type: 'error', start: 6, end: 7, text: '(' });
	});

	it('non lancia mai', () => {
		for (const s of ['', '"', '/', '\\', '((', '))', '-', '!', 'a:', ':', '<=', '"\\', '/\\']) {
			expect(() => tokenize(s)).not.toThrow();
		}
	});
});
