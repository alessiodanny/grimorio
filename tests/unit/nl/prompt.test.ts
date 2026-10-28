import { describe, expect, it } from 'vitest';
import { compileQuery } from '#lib/query/compile.ts';
import { knownKeys } from '#lib/query/operators/index.ts';
import '#lib/query/operators/all.ts';
import { parse } from '#lib/query/parser.ts';
import { SYNTAX_OPERATORS, SYNTAX_RULES } from '#lib/ui/syntax.ts';
import { NL_EXAMPLES } from '../../../src/lib/server/nl/examples.ts';
import { normalizePhrase } from '../../../src/lib/server/nl/normalize.ts';
import { buildSystemPrompt } from '../../../src/lib/server/nl/prompt.ts';

describe('normalizePhrase', () => {
	it('folds case, spaces and typographic punctuation, so equal phrases share a cache key', () => {
		expect(normalizePhrase('  Creature   ROSSE\tsotto l’euro ')).toBe(
			"creature rosse sotto l'euro"
		);
		expect(normalizePhrase('“Fulmine” e ‘Shock’')).toBe('"fulmine" e \'shock\'');
		expect(normalizePhrase('Elfi verdi')).toBe('elfi verdi');
	});
});

describe('buildSystemPrompt', () => {
	const prompt = buildSystemPrompt();

	it('is deterministic, with a short version hash', () => {
		const again = buildSystemPrompt();
		expect(again.text).toBe(prompt.text);
		expect(again.version).toBe(prompt.version);
		expect(prompt.version).toMatch(/^[0-9a-f]{12}$/);
	});

	it('lists every registered key and every example of the syntax guide', () => {
		for (const key of knownKeys().filter((k) => !k.startsWith('__'))) {
			expect(prompt.text, key).toContain(`\`${key}\``);
		}
		for (const { example } of [...SYNTAX_OPERATORS, ...SYNTAX_RULES]) {
			expect(prompt.text, example).toContain(example);
		}
	});

	it('contains no source code (a broken template literal would swallow it)', () => {
		expect(prompt.text).not.toMatch(/function |const |=> |\$\{/);
	});

	it('is written in English, whatever the locale of the server', () => {
		expect(prompt.text).toContain('The type line contains the word');
		expect(prompt.text).not.toContain('La riga del tipo');
	});

	it('includes the examples, in Italian and English', () => {
		for (const example of NL_EXAMPLES) expect(prompt.text).toContain(example.phrase);
		const langs = new Set(NL_EXAMPLES.map((e) => e.lang));
		expect(langs).toEqual(new Set(['it', 'en']));
	});
});

describe('NL_EXAMPLES', () => {
	it('has only queries that parse and compile without warnings', () => {
		for (const { phrase, query, status } of NL_EXAMPLES) {
			if (status === 'unsupported') {
				expect(query, phrase).toBe('');
				continue;
			}
			const parsed = parse(query);
			expect(parsed.ok, `${phrase} → ${query}`).toBe(true);
			if (!parsed.ok) continue;
			expect(compileQuery(parsed.ast).warnings, `${phrase} → ${query}`).toEqual([]);
		}
	});

	it('has some phrases that cannot become a search', () => {
		expect(NL_EXAMPLES.filter((e) => e.status === 'unsupported').length).toBeGreaterThanOrEqual(3);
	});
});
