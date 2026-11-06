import { describe, expect, it } from 'vitest';
import { playGame } from '../../../../src/lib/deck/trial/game.ts';
import { allCopies, deckOf, land, libraryOf, trialCard } from './helpers.ts';

const forest = trialCard('Forest', {}, land(['G']), { quantity: 60 });
const island = trialCard('Island', {}, land(['U']));
const gate = trialCard('Gate', {}, land(['G', 'W'], true));
const big = trialCard('Big', { '9': 1 }); // never castable in these games
const one = trialCard('One', { G: 1 });
const two = trialCard('Two', { '1': 1, G: 1 });
const three = trialCard('Three', { '2': 1, G: 1 });
const solRing = trialCard('Sol Ring', { '1': 1 }, { kind: 'rock', colors: ['C'], amount: 2 });
const elves = trialCard('Elves', { G: 1 }, { kind: 'dork', colors: ['G'], amount: 1 });
const growth = trialCard('Growth', { '1': 1, G: 1 }, { kind: 'ramp', lands: 1 });
const colourless = trialCard('Colourless', { C: 1 });
const phyrexian = trialCard('Phyrexian', { 'B/P': 1 });

const BIGS = (n: number) => Array.from({ length: n }, () => 'Big');
const PLAY = { onThePlay: true, turns: 3 };

describe('playGame', () => {
	it('only lands, on the play: a land every turn, no draw on turn 1, nothing cast', () => {
		const deck = deckOf([forest]);
		const log = playGame(deck, allCopies(deck), PLAY);
		expect(log.landDrop).toEqual([true, true, true]);
		expect(log.landsSeen).toEqual([7, 8, 9]);
		expect(log.landsOnField).toEqual([1, 2, 3]);
		expect(log.casts).toEqual([[], [], []]);
	});

	it('on the draw it draws on turn 1', () => {
		const deck = deckOf([forest]);
		expect(playGame(deck, allCopies(deck), { onThePlay: false, turns: 1 }).landsSeen).toEqual([8]);
	});

	it('Sol Ring makes mana the turn it enters: a three-drop on turn 2', () => {
		const deck = deckOf([forest, solRing, three, big]);
		const log = playGame(
			deck,
			libraryOf(deck, ['Forest', 'Sol Ring', 'Three', 'Forest', ...BIGS(10)]),
			PLAY
		);
		expect(log.casts.slice(0, 2)).toEqual([[1], [3]]);
	});

	it('a mana creature makes mana from the turn after', () => {
		const deck = deckOf([forest, elves, big]);
		const log = playGame(deck, libraryOf(deck, ['Forest', 'Elves', 'Elves', ...BIGS(10)]), PLAY);
		// with the mana of the first Elves on turn 1, the second would come down on turn 1 too
		expect(log.casts.slice(0, 2)).toEqual([[1], [1]]);
	});

	it('a land that enters tapped pays from the turn after', () => {
		const deck = deckOf([gate, one, big]);
		const log = playGame(deck, libraryOf(deck, ['Gate', 'One', ...BIGS(10)]), PLAY);
		expect(log.casts.slice(0, 2)).toEqual([[], [1]]);
	});

	it('a ramp spell puts a land on the battlefield that pays from the turn after', () => {
		const deck = deckOf([forest, growth, three, big]);
		const log = playGame(
			deck,
			libraryOf(deck, ['Forest', 'Forest', 'Growth', 'Three', ...BIGS(10)]),
			PLAY
		);
		expect(log.landsOnField).toEqual([1, 3, 3]);
		expect(log.casts).toEqual([[], [2], [3]]);
	});

	it('plays the land that gives the colour it misses', () => {
		const deck = deckOf([island, forest, one, big]);
		const log = playGame(deck, libraryOf(deck, ['Island', 'Forest', 'One', ...BIGS(10)]), {
			onThePlay: true,
			turns: 1
		});
		expect(log.casts).toEqual([[1]]);
	});

	it('{C} needs a colourless source; Phyrexian mana takes any', () => {
		const deck = deckOf([forest, colourless, phyrexian, big]);
		const c = playGame(deck, libraryOf(deck, ['Forest', 'Colourless', ...BIGS(10)]), PLAY);
		expect(c.casts[0]).toEqual([]);
		const p = playGame(deck, libraryOf(deck, ['Forest', 'Phyrexian', ...BIGS(10)]), PLAY);
		expect(p.casts[0]).toEqual([1]);
	});

	it('the commander is always at hand: a key card from the turn it can be paid', () => {
		const commander = trialCard('Commander', { '2': 1, G: 1 });
		const deck = deckOf([forest, big], [commander]);
		const log = playGame(
			deck,
			libraryOf(deck, ['Forest', 'Forest', 'Forest', ...BIGS(4), 'Forest', 'Forest']),
			PLAY
		);
		expect(log.keyTurn).toEqual({ [commander.oracleId]: 3 });
		expect(log.casts[2]).toEqual([3]);
	});

	it('a key card counts from the turn it is drawn and can be paid; never drawn → null', () => {
		const islands = trialCard('Islands', {}, land(['U']), { quantity: 59 });
		const key = trialCard('Key', { '1': 1, U: 1 }, { kind: 'none' }, { key: true });
		const deck = deckOf([islands, key], [], ['U']);
		const order = libraryOf(deck, [...Array.from({ length: 8 }, () => 'Islands'), 'Key']);
		expect(playGame(deck, order, PLAY).keyTurn).toEqual({ [key.oracleId]: 3 });
		const never = libraryOf(deck, [...Array.from({ length: 20 }, () => 'Islands'), 'Key']);
		expect(playGame(deck, never, PLAY).keyTurn).toEqual({ [key.oracleId]: null });
	});

	it('a library that runs out: no error, the turns go on', () => {
		const deck = deckOf([forest, big]);
		const log = playGame(deck, libraryOf(deck, ['Forest', ...BIGS(7)]), {
			onThePlay: false,
			turns: 10
		});
		expect(log.landDrop).toHaveLength(10);
		expect(log.landsSeen[9]).toBe(1);
	});
});
