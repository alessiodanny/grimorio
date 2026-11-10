import { describe, expect, it } from 'vitest';
import {
	drawCard,
	landsInHand,
	landsInPlay,
	landsThisTurn,
	mulligan,
	newHand,
	playCard,
	putOnBottom,
	returnToHand,
	type HandState
} from '../../../../src/lib/deck/trial/hand.ts';
import { seeded } from '../../../../src/lib/deck/trial/random.ts';
import { allCopies, deckOf, land, libraryOf, trialCard } from './helpers.ts';

const deck = deckOf([
	trialCard('Forest', {}, land(['G']), { quantity: 24 }),
	trialCard('Bear', { '1': 1, G: 1 }, undefined, { quantity: 36 })
]);
const sorted = (xs: number[]) => [...xs].sort((a, b) => a - b);
const everything = (s: HandState) =>
	sorted([...s.hand, ...s.library, ...s.battlefield.map((p) => p.card)]);

describe('the trial hand', () => {
	it('a new hand: 7 cards, the rest in the library, nothing lost', () => {
		const s = newHand(deck, true, seeded(1));
		expect(s.hand).toHaveLength(7);
		expect(s.library).toHaveLength(53);
		expect(everything(s)).toEqual(sorted(allCopies(deck)));
		expect(s).toMatchObject({ mulligans: 0, toBottom: 0, turn: 0, onThePlay: true });
		expect(s.battlefield).toEqual([]);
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

	/** Turn 1 on the play, with this hand: Forest is card 0, Bear card 1. */
	const turnOne = (names: string[]): HandState => ({
		...drawCard(newHand(deck, true, seeded(8))),
		hand: libraryOf(deck, names)
	});

	it('playing a card moves it from the hand to the battlefield, on this turn', () => {
		const s = playCard(turnOne(['Bear', 'Forest', 'Bear']), 1);
		expect(s.hand).toEqual(libraryOf(deck, ['Bear', 'Bear']));
		expect(s.battlefield).toEqual([{ card: 0, turn: 1 }]);
		expect(s.library).toHaveLength(53);
		const both = playCard(s, 0);
		expect(both.battlefield).toEqual([
			{ card: 0, turn: 1 },
			{ card: 1, turn: 1 }
		]);
		expect(landsInPlay(both, deck)).toBe(1);
	});

	it('nothing is played in the opening hand, while cards wait for the bottom, or out of range', () => {
		const rng = seeded(9);
		const opening = newHand(deck, true, rng);
		expect(playCard(opening, 0)).toBe(opening);
		const waiting = { ...mulligan(opening, false, rng), turn: 1 };
		expect(playCard(waiting, 0)).toBe(waiting);
		const s = turnOne(['Forest']);
		expect(playCard(s, 1)).toBe(s);
		expect(playCard(s, -1)).toBe(s);
	});

	it('one land per turn is counted, not enforced: the second one is played all the same', () => {
		let s = playCard(turnOne(['Forest', 'Forest', 'Bear']), 0);
		expect(landsThisTurn(s, deck)).toBe(1);
		s = playCard(playCard(s, 0), 0);
		expect(landsThisTurn(s, deck)).toBe(2);
		expect(landsInPlay(s, deck)).toBe(2);
		// a new turn, no land played yet
		const next = drawCard(s);
		expect(landsThisTurn(next, deck)).toBe(0);
		expect(landsInPlay(next, deck)).toBe(2);
	});

	it('a card goes back to the end of the hand, and no longer counts for its turn', () => {
		const s = playCard(playCard(turnOne(['Forest', 'Bear', 'Forest']), 0), 1);
		const back = returnToHand(s, 0);
		expect(back.battlefield).toEqual([{ card: 0, turn: 1 }]);
		expect(back.hand).toEqual(libraryOf(deck, ['Bear', 'Forest']));
		expect(landsThisTurn(back, deck)).toBe(1);
		expect(returnToHand(back, 1)).toBe(back);
		expect(returnToHand(back, -1)).toBe(back);
	});

	it('a new hand and a mulligan start with an empty battlefield', () => {
		const rng = seeded(10);
		const played = playCard(turnOne(['Forest']), 0);
		expect(newHand(deck, true, rng).battlefield).toEqual([]);
		const opening = { ...newHand(deck, true, rng), battlefield: played.battlefield };
		expect(mulligan(opening, false, rng).battlefield).toEqual([]);
	});
});
