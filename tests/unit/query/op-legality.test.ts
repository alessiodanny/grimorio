import { describe, expect, it } from 'vitest';
import { makeCard } from './fixtures';
import { compile, warning } from './op-helpers';

const card = makeCard({
	legalities: {
		modern: 'legal',
		legacy: 'banned',
		vintage: 'restricted',
		standard: 'not_legal'
	}
});

describe('f / format / legal', () => {
	it('legal e restricted valgono', () => {
		expect(compile('f', 'modern')(card)).toBe(true);
		expect(compile('format', 'vintage')(card)).toBe(true);
		expect(compile('legal', 'MODERN')(card)).toBe(true);
		expect(compile('f', 'modern', '=')(card)).toBe(true);
	});
	it('banned e not_legal non valgono', () => {
		expect(compile('f', 'legacy')(card)).toBe(false);
		expect(compile('f', 'standard')(card)).toBe(false);
	});
	it('formato sconosciuto non corrisponde, senza warning', () => {
		expect(compile('f', 'nonesiste')(card)).toBe(false);
		expect(compile('f', 'constructor')(card)).toBe(false);
	});
	it('!= nega; altri operatori → warning', () => {
		expect(compile('f', 'modern', '!=')(card)).toBe(false);
		expect(compile('f', 'legacy', '!=')(card)).toBe(true);
		expect(warning('f', 'modern', '>')).toMatch(/f/);
	});
});

describe('banned / restricted', () => {
	it('banned:legacy', () => {
		expect(compile('banned', 'legacy')(card)).toBe(true);
		expect(compile('banned', 'modern')(card)).toBe(false);
		expect(compile('banned', 'vintage')(card)).toBe(false);
		expect(compile('banned', 'Legacy', '=')(card)).toBe(true);
		expect(compile('banned', 'legacy', '!=')(card)).toBe(false);
	});
	it('restricted:vintage', () => {
		expect(compile('restricted', 'vintage')(card)).toBe(true);
		expect(compile('restricted', 'legacy')(card)).toBe(false);
		expect(compile('restricted', 'zzz')(card)).toBe(false);
		expect(compile('restricted', 'vintage', '!=')(card)).toBe(false);
		expect(warning('banned', 'legacy', '<')).toMatch(/banned/);
	});
});
