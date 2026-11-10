import { describe, expect, it } from 'vitest';
import { DECK_ID_RE, deckSlug, newDeckId } from '../../../src/lib/server/deck/ids.ts';

describe('newDeckId', () => {
	it('makes 10 base62 characters, different every time', () => {
		const ids = Array.from({ length: 2000 }, newDeckId);
		for (const id of ids) expect(id).toMatch(DECK_ID_RE);
		expect(new Set(ids).size).toBe(ids.length);
		// every character shows up: no bias towards the first 62 % 256 values
		expect(new Set(ids.join('')).size).toBe(62);
	});
});

describe('deckSlug', () => {
	it('turns names into URL segments', () => {
		expect(deckSlug("Atraxa, Praetors' Voice — Superfriends!")).toBe(
			'atraxa-praetors-voice-superfriends'
		);
		expect(deckSlug('Ëlfi a Profusione')).toBe('elfi-a-profusione');
		expect(deckSlug('x'.repeat(80))).toHaveLength(60);
		expect(deckSlug(`${'a'.repeat(59)} b`)).toBe('a'.repeat(59));
	});

	it('never gives an empty slug or the editor segment', () => {
		expect(deckSlug('!!!')).toBe('deck');
		expect(deckSlug('稲妻')).toBe('deck');
		expect(deckSlug('Edit')).toBe('deck');
		expect(deckSlug('EXPORT')).toBe('deck');
		// the trial hand and the budget version live next to the slug too (fase 10 §6.1)
		expect(deckSlug('Prova')).toBe('deck');
		expect(deckSlug('Budget')).toBe('deck');
		expect(deckSlug('Prova rapida')).toBe('prova-rapida');
	});
});
