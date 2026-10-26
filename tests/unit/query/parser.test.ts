import { describe, expect, it } from 'vitest';
import { parse } from '#lib/query/parser';
import type { Node } from '#lib/query/ast';

const ast = (s: string): Node | null => {
	const r = parse(s);
	if (!r.ok) throw new Error(`parse failed: ${r.error.message}`);
	return r.ast;
};
const fails = (s: string) => {
	const r = parse(s);
	if (r.ok) throw new Error(`expected failure for ${s}`);
	return r.error;
};
const term = (key: string | null, raw: string, op = ':') =>
	expect.objectContaining({ kind: 'term', key, op, value: { type: 'word', raw } });

describe('parse', () => {
	it('AND implicito', () => {
		expect(ast('t:creature c:r')).toMatchObject({
			kind: 'and',
			children: [term('t', 'creature'), term('c', 'r')]
		});
	});

	it("or lega meno dell'AND", () => {
		expect(ast('a or b c')).toMatchObject({
			kind: 'or',
			children: [term(null, 'a'), { kind: 'and', children: [term(null, 'b'), term(null, 'c')] }]
		});
		expect(ast('a OR b')).toMatchObject({ kind: 'or' });
	});

	it('negazione di gruppo e di termine', () => {
		expect(ast('-(t:land or t:token)')).toMatchObject({
			kind: 'not',
			child: { kind: 'or', children: [term('t', 'land'), term('t', 'token')] }
		});
		expect(ast('-t:land')).toMatchObject({ kind: 'not', child: term('t', 'land') });
		expect(ast('--a')).toMatchObject({ kind: 'not', child: { kind: 'not' } });
	});

	it('operatori di confronto', () => {
		expect(ast('mv>=3')).toMatchObject(term('mv', '3', '>='));
		expect(ast('c!=r')).toMatchObject(term('c', 'r', '!='));
		expect(ast('pow<tou')).toMatchObject(term('pow', 'tou', '<'));
	});

	it('stringhe e regex senza delimitatori', () => {
		expect(ast('o:"draw a card"')).toMatchObject({
			kind: 'term',
			value: { type: 'string', raw: 'draw a card' }
		});
		expect(ast('o:"say \\"hi\\""')).toMatchObject({ value: { type: 'string', raw: 'say "hi"' } });
		expect(ast('o:/^\\{T\\}:/')).toMatchObject({
			kind: 'term',
			value: { type: 'regex', raw: '^\\{T\\}:' }
		});
		expect(ast('o:/a\\/b/')).toMatchObject({ value: { type: 'regex', raw: 'a\\/b' } });
		expect(ast('/bolt$/')).toMatchObject({ key: null, value: { type: 'regex', raw: 'bolt$' } });
	});

	it('nome esatto', () => {
		expect(ast('!"Lightning Bolt"')).toMatchObject({ kind: 'exact', value: 'Lightning Bolt' });
		expect(ast('!bolt')).toMatchObject({ kind: 'exact', value: 'bolt' });
	});

	it('and esplicito ignorato, or/and ai margini sono parole', () => {
		expect(ast('t:goblin AND c:r')).toMatchObject({
			kind: 'and',
			children: [term('t', 'goblin'), term('c', 'r')]
		});
		expect(ast('OR')).toMatchObject(term(null, 'OR'));
		expect(ast('or a')).toMatchObject({
			kind: 'and',
			children: [term(null, 'or'), term(null, 'a')]
		});
		expect(ast('a or')).toMatchObject({
			kind: 'and',
			children: [term(null, 'a'), term(null, 'or')]
		});
		expect(ast('(a or)')).toMatchObject({ kind: 'and' });
		expect(ast('and')).toMatchObject(term(null, 'and'));
		expect(ast('t:or')).toMatchObject(term('t', 'or'));
	});

	it('parole con caratteri speciali', () => {
		expect(ast("bolt's")).toMatchObject(term(null, "bolt's"));
		expect(ast('+1/+1')).toMatchObject(term(null, '+1/+1'));
		expect(ast('o:+1/+1')).toMatchObject(term('o', '+1/+1'));
	});

	it('query vuota', () => {
		expect(parse('')).toEqual({ ok: true, ast: null });
		expect(parse('   ')).toEqual({ ok: true, ast: null });
	});

	it('posizioni', () => {
		const n = ast('c:r t:elf');
		expect(n).toMatchObject({
			kind: 'and',
			span: { start: 0, end: 9 },
			children: [
				{ span: { start: 0, end: 3 }, keySpan: { start: 0, end: 1 } },
				{ span: { start: 4, end: 9 }, keySpan: { start: 4, end: 5 } }
			]
		});
		expect(ast('x -(a or b)')).toMatchObject({
			children: [{}, { kind: 'not', span: { start: 2, end: 11 } }]
		});
		expect(ast('!"a b"')).toMatchObject({ span: { start: 0, end: 6 } });
	});

	it('errori di parentesi', () => {
		const open = fails('(t:land');
		expect(open.start).toBe(0);
		expect(open.message.toLowerCase()).toContain('parentesi');
		const close = fails('t:land)');
		expect(close).toMatchObject({ start: 6, end: 7 });
		expect(close.message.toLowerCase()).toContain('parentesi');
		expect(fails('a (b (c)').start).toBe(2);
		expect(fails('()').message).toBe('Espressione mancante');
	});

	it('errori di stringa, regex e operatore', () => {
		expect(fails('o:"draw')).toMatchObject({ start: 2, message: 'Stringa non chiusa' });
		expect(fails('o:/abc')).toMatchObject({ start: 2, message: 'Regex non chiusa' });
		expect(fails('mv>=')).toMatchObject({
			start: 2,
			end: 4,
			message: "Manca il valore dopo l'operatore"
		});
		expect(fails('t: elf').start).toBe(1);
		expect(fails('!').message).toContain('!');
		expect(fails('a -').start).toBe(2);
		expect(fails('- a').start).toBe(0);
	});

	it("segnala l'errore più a sinistra", () => {
		expect(fails('a "b (c').start).toBe(2);
	});

	it("limita l'annidamento invece di andare in stack overflow", () => {
		const parens = parse('('.repeat(2000) + 'a' + ')'.repeat(2000));
		expect(parens).toMatchObject({ ok: false, error: { message: 'Troppe parentesi annidate' } });
		const negs = parse('-'.repeat(20000) + 'a');
		expect(negs).toMatchObject({ ok: false, error: { message: 'Troppe parentesi annidate' } });
		expect(parse('-'.repeat(20000)).ok).toBe(false);
		expect(parse('('.repeat(100) + 'a' + ')'.repeat(100)).ok).toBe(true);
		expect(parse('-'.repeat(100) + 'a').ok).toBe(true);
	});
});
