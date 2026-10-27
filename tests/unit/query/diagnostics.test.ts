import { describe, expect, it } from 'vitest';
import { compileQuery, ORDER_KEYS } from '#lib/query/compile';
import { DIAGNOSTIC_CODES, type Diagnostic } from '#lib/query/diagnostics';
import { parse } from '#lib/query/parser';

/** Il primo errore o avviso della query. */
function first(q: string): Diagnostic {
	const r = parse(q);
	if (!r.ok) return r.error;
	const [w] = compileQuery(r.ast).warnings;
	if (!w) throw new Error(`no diagnostic for ${q}`);
	return w;
}

/** Una query per ogni codice: insieme provano che la lista esportata è quella che la libreria produce. */
const EXAMPLES: Record<string, string> = {
	unclosed_string: 'o:"draw',
	unclosed_regex: 'o:/abc',
	unclosed_paren: '(t:elf',
	extra_paren: 't:elf)',
	missing_negated_term: 'a -',
	missing_value: 'mv>=',
	missing_exact_name: '!',
	missing_expression: '()',
	too_deep: '('.repeat(101) + 'a' + ')'.repeat(101),
	empty_value: 'o:""',
	unknown_key: 'zzzzzzzz:elf',
	unknown_key_suggestion: 'tpye:elf',
	invalid_operator: 't>creature',
	invalid_value: 'mv:abc',
	invalid_order: 'order:boh',
	invalid_dir: 'dir:up',
	invalid_unique: 'unique:all',
	invalid_include: 'include:all',
	unknown_is_value: 'is:boh',
	regex_not_supported: 't:/gob/',
	regex_too_long: `o:/${'a'.repeat(201)}/`,
	invalid_regex: 'o:/(unclosed/'
};

describe('diagnostics: code + params', () => {
	it('every exported code is produced by some query, and vice versa', () => {
		// `invalid_expression` è difensivo: il parser non lascia token dopo l'espressione.
		const reachable = DIAGNOSTIC_CODES.filter((c) => c !== 'invalid_expression');
		expect(Object.keys(EXAMPLES).sort()).toEqual([...reachable].sort());
		for (const [code, q] of Object.entries(EXAMPLES)) expect(first(q).code, q).toBe(code);
	});

	it('parse errors carry code, params, Italian message and span', () => {
		expect(first('o:"draw')).toEqual({
			code: 'unclosed_string',
			params: {},
			message: 'Stringa non chiusa',
			start: 2,
			end: 7
		});
	});

	it('warnings carry the params the UI interpolates', () => {
		expect(first('tpye:elf')).toEqual({
			code: 'unknown_key_suggestion',
			params: { key: 'tpye', suggestion: 'type' },
			message: 'Chiave sconosciuta: tpye. Forse intendevi type?',
			start: 0,
			end: 8
		});
		expect(first('mv:abc')).toMatchObject({
			code: 'invalid_value',
			params: { key: 'mv', value: 'abc' },
			message: 'Valore non valido per mv: "abc"'
		});
		expect(first('order:boh')).toMatchObject({
			code: 'invalid_order',
			params: { value: 'boh', values: ORDER_KEYS.join(', ') }
		});
		expect(first(`o:/${'a'.repeat(201)}/`)).toMatchObject({
			code: 'regex_too_long',
			params: { max: '200' }
		});
	});
});
