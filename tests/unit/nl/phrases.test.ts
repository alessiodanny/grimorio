import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NL_EXAMPLES } from '../../../src/lib/server/nl/examples.ts';
import { normalizePhrase } from '../../../src/lib/server/nl/normalize.ts';
import { queryProblem } from '../../../src/lib/server/nl/service.ts';

interface EvalPhrase {
	id: number;
	lang: 'it' | 'en';
	category: string;
	phrase: string;
	expected: 'ok' | 'unsupported';
	query: string;
}

const phrases: EvalPhrase[] = JSON.parse(
	readFileSync(new URL('../../nl/phrases.json', import.meta.url), 'utf8')
);

describe('eval set (tests/nl/phrases.json)', () => {
	it('has about a hundred phrases with unique ids, in both languages', () => {
		expect(phrases.length).toBeGreaterThanOrEqual(90);
		expect(new Set(phrases.map((p) => p.id)).size).toBe(phrases.length);
		expect(new Set(phrases.map((p) => p.lang))).toEqual(new Set(['it', 'en']));
		expect(phrases.filter((p) => p.expected === 'unsupported').length).toBeGreaterThanOrEqual(10);
	});

	it('has reference queries that parse and compile without warnings', () => {
		for (const p of phrases) {
			if (p.expected === 'unsupported') {
				expect(p.query, p.phrase).toBe('');
				continue;
			}
			expect(queryProblem(p.query), `${p.id} ${p.phrase} → ${p.query}`).toBeNull();
		}
	});

	it('shares no phrase with the examples of the prompt', () => {
		const examples = new Set(NL_EXAMPLES.map((e) => normalizePhrase(e.phrase)));
		for (const p of phrases) expect(examples.has(normalizePhrase(p.phrase)), p.phrase).toBe(false);
		expect(new Set(phrases.map((p) => normalizePhrase(p.phrase))).size).toBe(phrases.length);
	});
});
