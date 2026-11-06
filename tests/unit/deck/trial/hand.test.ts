import { describe, expect, it } from 'vitest';
import {
	drawCard,
	landsInHand,
	mulligan,
	newHand,
	putOnBottom,
	type HandState
} from '../../../../src/lib/deck/trial/hand.ts';
import { seeded } from '../../../../src/lib/deck/trial/random.ts';
import { allCopies, deckOf, land, trialCard } from './helpers.ts';

const deck = deckOf([
	trialCard('Forest', {}, land(['G']), { quantity: 24 }),
	trialCard('Bear', { '1': 1, G: 1 }, undefined, { quantity: 36 })
]);
const sorted = (xs: number[]) => [...xs].sort((a, b) => a - b);
const everything = (s: HandState) => sorted([...s.hand, ...s.library]);

describe('the trial hand', () => {
	it('a new hand: 7 cards, the rest in the library, nothing lost', () => {
		const s = newHand(deck, true, seeded(1));
		expect(s.hand).toHaveLength(7);
		expect(s.library).toHaveLength(53);
		expect(everything(s)).toEqual(sorted(allCopies(deck)));
		expect(s).toMatchObject({ mulligans: 0, toBottom: 0, turn: 0, onThePlay: true });
	});

	it('London mulligan: 7 new cards, then as many on the bottom as mulligans taken', () => {
		const rng = seeded(2);
		const first = mulligan(newHand(deck, true, rng), false, rng);
		expect(first).toMatchObject({ mulligans: 1, toBottom: 1 });
		expect(first.hand).toHaveLength(7);
		expect(everything(first)).toEqual(sorted(allCopies(deck)));
		// no second mulligan before the cards are on the bottom
		expect(mulligan(first, false, rng)).toBe(first);
		const card = first.hand[3];
		const after = putOnBottom(first, 3);
		expect(after.hand).toHaveLength(6);
		expect(after.library.at(-1)).toBe(card);
		expect(after.toBottom).toBe(0);
		expect(mulligan(after, false, rng)).toMatchObject({ mulligans: 2, toBottom: 2 });
	});

	it('Commander: the first mulligan is free', () => {
		const rng = seeded(3);
		const first = mulligan(newHand(deck, true, rng), true, rng);
		expect(first).toMatchObject({ mulligans: 1, toBottom: 0 });
		expect(mulligan(first, true, rng)).toMatchObject({ mulligans: 2, toBottom: 1 });
	});

	it('on the play no draw on turn 1; on the draw one', () => {
		const play = drawCard(newHand(deck, true, seeded(4)));
		expect(play).toMatchObject({ turn: 1 });
		expect(play.hand).toHaveLength(7);
		expect(drawCard(play).hand).toHaveLength(8);
		const draw = drawCard(newHand(deck, false, seeded(4)));
		expect(draw.hand).toHaveLength(8);
		expect(draw.library).toHaveLength(52);
	});

	it('no draw while cards wait to go on the bottom; no mulligan after turn 0', () => {
		const rng = seeded(5);
		const waiting = mulligan(newHand(deck, true, rng), false, rng);
		expect(drawCard(waiting)).toBe(waiting);
		const started = drawCard(putOnBottom(waiting, 0));
		expect(mulligan(started, false, rng)).toBe(started);
	});

	it('drawing past the end of a small library: the turn goes on, no card', () => {
		const small = deckOf([trialCard('Forest', {}, land(['G']), { quantity: 8 })]);
		let s = newHand(small, false, seeded(6));
		for (let i = 0; i < 5; i++) s = drawCard(s);
		expect(s.turn).toBe(5);
		expect(s.hand).toHaveLength(8);
		expect(s.library).toEqual([]);
	});

	it('counts the lands in hand', () => {
		const s = newHand(deck, true, seeded(7));
		const lands = s.hand.filter((i) => deck.cards[i].mana.kind === 'land').length;
		expect(landsInHand(s, deck)).toBe(lands);
	});
});
