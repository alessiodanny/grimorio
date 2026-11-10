import { describe, expect, it } from 'vitest';
import { newCardsFor } from '../../../src/lib/server/searches/new-cards.ts';
import { SEARCH_LIMITS } from '../../../src/lib/searches/limits.ts';
import { buildMiniIndex } from '../search/mini-index.ts';

const index = buildMiniIndex();

describe('newCardsFor (fase 10 §9)', () => {
	it('the cards a search finds, one entry per card, in name order, with a printing to link', () => {
		const found = newCardsFor(index, 't:dragon')!;
		expect(found.count).toBeGreaterThan(0);
		expect(
			found.cards.every((c) => /dragon/i.test(index.byOracleId.get(c.oracleId)!.faces[0].typeLine))
		).toBe(true);
		expect(found.cards.map((c) => c.name)).toEqual(
			[...found.cards.map((c) => c.name)].sort((a, b) => a.localeCompare(b))
		);
		expect(found.cards[0]).toEqual({
			oracleId: expect.any(String),
			name: expect.any(String),
			set: expect.any(String),
			cn: expect.any(String),
			lang: expect.any(String)
		});
		// unique:prints lists printings: still one entry per card
		const prints = newCardsFor(index, 't:dragon unique:prints')!;
		expect(new Set(prints.cards.map((c) => c.oracleId)).size).toBe(prints.cards.length);
		expect(prints.count).toBe(found.count);
	});

	it('at most 20 cards listed, the count says how many', () => {
		const all = newCardsFor(index, 'cmc>=0')!;
		expect(all.count).toBeGreaterThan(SEARCH_LIMITS.newCards);
		expect(all.cards).toHaveLength(SEARCH_LIMITS.newCards);
	});

	it('an empty or broken search finds nothing to say', () => {
		expect(newCardsFor(index, '')).toBeNull();
		expect(newCardsFor(index, '   ')).toBeNull();
		expect(newCardsFor(index, 't:(')).toBeNull();
	});
});
