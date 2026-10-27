import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
	DIAGNOSTIC_CODES,
	diagnostic,
	type DiagnosticCode,
	type DiagnosticParams
} from '#lib/query/diagnostics.ts';
import { diagnosticMessage } from '#lib/ui/diagnostic-message.ts';

const SAMPLE: { [C in DiagnosticCode]: DiagnosticParams<C> } = {
	unclosed_string: {},
	unclosed_regex: {},
	unclosed_paren: {},
	extra_paren: {},
	missing_negated_term: {},
	missing_value: {},
	missing_exact_name: {},
	missing_expression: {},
	invalid_expression: {},
	too_deep: {},
	empty_value: {},
	unknown_key: { key: 'KEY1' },
	unknown_key_suggestion: { key: 'KEY1', suggestion: 'SUGG2' },
	invalid_operator: { key: 'KEY1' },
	invalid_value: { key: 'KEY1', value: 'VAL3' },
	invalid_order: { value: 'VAL3', values: 'VALS4' },
	invalid_dir: { value: 'VAL3', values: 'VALS4' },
	invalid_unique: { value: 'VAL3', values: 'VALS4' },
	invalid_include: { value: 'VAL3', values: 'VALS4' },
	unknown_is_value: { value: 'VAL3' },
	regex_not_supported: { key: 'KEY1' },
	regex_too_long: { max: '200' },
	invalid_regex: {}
};

const sample = (code: DiagnosticCode) => diagnostic(code, SAMPLE[code] as never);
const keys = (locale: string) =>
	Object.keys(
		JSON.parse(readFileSync(new URL(`../../../messages/${locale}.json`, import.meta.url), 'utf8'))
	).sort();

describe('diagnosticMessage', () => {
	it('it.json and en.json have the same keys', () => {
		expect(keys('en')).toEqual(keys('it'));
	});

	it('every code has a message in both locales, with its params interpolated', () => {
		for (const code of DIAGNOSTIC_CODES) {
			const d = sample(code);
			const it = diagnosticMessage(d, 'it');
			const en = diagnosticMessage(d, 'en');
			expect(en, code).not.toBe(it);
			for (const value of Object.values(d.params)) {
				expect(it, code).toContain(value);
				expect(en, code).toContain(value);
			}
			// il testo italiano dell'API e quello dell'interfaccia sono lo stesso
			expect(it, code).toBe(d.message);
		}
	});

	it('renders representative codes in English and Italian', () => {
		const unknown = diagnostic('unknown_key_suggestion', { key: 'tt', suggestion: 't' });
		expect(diagnosticMessage(unknown, 'en')).toBe('Unknown key: tt. Did you mean t?');
		expect(diagnosticMessage(unknown, 'it')).toBe('Chiave sconosciuta: tt. Forse intendevi t?');
		const paren = diagnostic('unclosed_paren', {});
		expect(diagnosticMessage(paren, 'en')).toBe('Unclosed parenthesis');
		expect(diagnosticMessage(paren, 'it')).toBe('Parentesi non chiusa');
		const value = diagnostic('invalid_value', { key: 'mv', value: 'abc' });
		expect(diagnosticMessage(value, 'en')).toBe('Invalid value for mv: "abc"');
	});
});
