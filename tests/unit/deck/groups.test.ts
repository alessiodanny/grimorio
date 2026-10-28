import { describe, expect, it } from 'vitest';
import { groupDeck, groupOf } from '../../../src/lib/deck/groups.ts';
import { basic, card, entry } from './helpers.ts';

describe('groupDeck', () => {
	it('puts each card in its first type, lands last, by mana value then name', () => {
		const ornithopter = card('Ornithopter', { types: ['artifact', 'creature'], cmc: 0 });
		const goyf = card('Tarmogoyf', { cmc: 2 });
		const bolt = card('Lightning Bolt', { types: ['instant'], cmc: 1 });
		const ring = card('Sol Ring', { types: ['artifact'], cmc: 1 });
		const arbor = card('Dryad Arbor', { types: ['land', 'creature'], cmc: 0 });
		expect(groupOf(arbor)).toBe('creature');
		expect(groupOf(null)).toBe('other');
		const decks = groupDeck([
			entry('main', 4, goyf),
			entry('main', 20, basic('Forest', 'G')),
			entry('main', 4, bolt),
			entry('side', 2, ring),
			entry('main', 1, null, 'Gone'),
			entry('main', 4, ornithopter),
			entry('main', 1, arbor)
		]);
		expect(
			decks.map((b) => [
				b.board,
				b.count,
				b.groups.map((g) => [g.key, g.count, g.rows.map((r) => r.cardName)])
			])
		).toEqual([
			[
				'main',
				34,
				[
					['creature', 9, ['Dryad Arbor', 'Ornithopter', 'Tarmogoyf']],
					['instant', 4, ['Lightning Bolt']],
					['land', 20, ['Forest']],
					['other', 1, ['Gone']]
				]
			],
			['side', 2, [['artifact', 2, ['Sol Ring']]]]
		]);
	});
});
