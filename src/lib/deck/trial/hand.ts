/**
 * The trial hand played by hand (spec fase 10 §6.2): a new hand of 7, the London mulligan (7 new
 * cards, then as many on the bottom as mulligans taken, chosen by the person; in Commander the
 * first is free), and «Draw», which moves to the next turn. From turn 1 a card of the hand can be
 * played onto the battlefield and taken back; one land per turn is counted, not enforced. Pure
 * functions: each returns a new state.
 */
import { shuffle } from './random.ts';
import type { Rng, TrialDeck } from './types.ts';

/** A card on the battlefield and the turn it was played on. */
export interface Played {
	card: number;
	turn: number;
}

export interface HandState {
	/** Indices of `deck.cards`, one per copy; the next card drawn is the first. */
	library: number[];
	hand: number[];
	/** In the order played. */
	battlefield: Played[];
	mulligans: number;
	/** Cards still to put on the bottom after the last mulligan. */
	toBottom: number;
	/** 0: the opening hand, before the first «Draw». */
	turn: number;
	onThePlay: boolean;
}

const dealt = (cards: number[]) => ({
	hand: cards.slice(0, 7),
	library: cards.slice(7),
	battlefield: []
});

export function newHand(deck: TrialDeck, onThePlay: boolean, rng: Rng): HandState {
	const copies = deck.cards.flatMap((c, i) => Array.from({ length: c.quantity }, () => i));
	return { ...dealt(shuffle(copies, rng)), mulligans: 0, toBottom: 0, turn: 0, onThePlay };
}

export function mulligan(state: HandState, commander: boolean, rng: Rng): HandState {
	if (state.turn !== 0 || state.toBottom > 0) return state;
	const mulligans = state.mulligans + 1;
	return {
		...state,
		...dealt(shuffle([...state.hand, ...state.library], rng)),
		mulligans,
		toBottom: Math.max(0, mulligans - (commander ? 1 : 0))
	};
}

export function putOnBottom(state: HandState, handIndex: number): HandState {
	if (state.toBottom === 0 || handIndex < 0 || handIndex >= state.hand.length) return state;
	return {
		...state,
		hand: state.hand.filter((_, i) => i !== handIndex),
		library: [...state.library, state.hand[handIndex]],
		toBottom: state.toBottom - 1
	};
}

export function drawCard(state: HandState): HandState {
	if (state.toBottom > 0) return state;
	const turn = state.turn + 1;
	if ((turn === 1 && state.onThePlay) || state.library.length === 0) return { ...state, turn };
	return {
		...state,
		turn,
		hand: [...state.hand, state.library[0]],
		library: state.library.slice(1)
	};
}

export function playCard(state: HandState, handIndex: number): HandState {
	if (state.turn === 0 || state.toBottom > 0 || handIndex < 0 || handIndex >= state.hand.length)
		return state;
	return {
		...state,
		hand: state.hand.filter((_, i) => i !== handIndex),
		battlefield: [...state.battlefield, { card: state.hand[handIndex], turn: state.turn }]
	};
}

/** Back to the end of the hand. */
export function returnToHand(state: HandState, fieldIndex: number): HandState {
	if (fieldIndex < 0 || fieldIndex >= state.battlefield.length) return state;
	return {
		...state,
		hand: [...state.hand, state.battlefield[fieldIndex].card],
		battlefield: state.battlefield.filter((_, i) => i !== fieldIndex)
	};
}

export const isLand = (deck: TrialDeck, card: number): boolean =>
	deck.cards[card].mana.kind === 'land';

export const landsInHand = (state: HandState, deck: TrialDeck): number =>
	state.hand.filter((i) => isLand(deck, i)).length;

export const landsInPlay = (state: HandState, deck: TrialDeck): number =>
	state.battlefield.filter((p) => isLand(deck, p.card)).length;

/** More than one is allowed, and the page says so. */
export const landsThisTurn = (state: HandState, deck: TrialDeck): number =>
	state.battlefield.filter((p) => p.turn === state.turn && isLand(deck, p.card)).length;
