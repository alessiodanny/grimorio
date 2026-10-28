import { describe, expect, it } from 'vitest';
import type { LegalityProblem } from '#lib/deck/legality.ts';
import { legalityMessage } from '#lib/ui/legality-message.ts';

const SAMPLES: LegalityProblem[] = [
	{ code: 'card-banned', name: 'NAME1' },
	{ code: 'card-not-legal', name: 'NAME1' },
	{ code: 'restricted-copies', name: 'NAME1', count: 2, max: 1 },
	{ code: 'too-many-copies', name: 'NAME1', count: 5, max: 4 },
	{ code: 'main-size', count: 59, min: 60 },
	{ code: 'main-size', count: 98, exact: 100 },
	{ code: 'side-size', count: 16, max: 15 },
	{ code: 'side-size', count: 3, max: 0 },
	{ code: 'commander-count', names: [] },
	{ code: 'commander-not-eligible', names: ['NAME1'] },
	{ code: 'commander-pairing', names: ['NAME1', 'NAME2'] },
	{ code: 'outside-identity', name: 'NAME1' },
	{ code: 'unknown-card', name: 'NAME1' }
];

describe('legalityMessage', () => {
	it('has a sentence for every problem in both languages, with its values', () => {
		for (const p of SAMPLES) {
			const it = legalityMessage(p, 'it');
			const en = legalityMessage(p, 'en');
			expect(it, p.code).not.toBe(en);
			for (const text of [it, en]) {
				expect(text, p.code).not.toMatch(/[{}]/);
				for (const [key, value] of Object.entries(p)) {
					// "no sideboard" does not say "at most 0"
					if (key === 'code' || (key === 'max' && value === 0)) continue;
					for (const v of [value].flat()) expect(text, p.code).toContain(String(v));
				}
			}
		}
	});

	it('reads well', () => {
		expect(
			legalityMessage({ code: 'too-many-copies', name: 'Sol Ring', count: 2, max: 1 }, 'en')
		).toBe('Sol Ring: 2 copies (1 at most)');
		expect(legalityMessage({ code: 'main-size', count: 98, exact: 100 }, 'it')).toBe(
			'Il mazzo ha 98 carte: ne servono esattamente 100'
		);
	});
});
