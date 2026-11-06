/**
 * One game of the simulation, from a given order of the library (spec fase 10 §6.4). Each turn: draw
 * (not on turn 1 on the play), play a land, cast the ramp it can pay, then the most expensive spell
 * it can pay, and again while mana is left. No opponents, no interaction, no extra draws.
 */
import type { ManaColor } from '../types.ts';
import { payWith } from './pay.ts';
import type { ManaUnit, TrialCard, TrialDeck } from './types.ts';

/** What happened in one game; index 0 is turn 1. */
export interface GameLog {
	landDrop: boolean[];
	/** Lands on the battlefield at the end of the turn: played and put there by ramp spells. */
	landsOnField: number[];
	/** Land cards seen so far (opening hand and draws). */
	landsSeen: number[];
	/** Mana value of every card cast in the turn. */
	casts: number[][];
	/** Key cards and commanders: the first turn one is at hand and can be paid, or null. */
	keyTurn: Record<string, number | null>;
}

interface Source {
	colors: ManaUnit;
	amount: number;
	/** First turn it makes mana. */
	from: number;
}

const isLand = (card: TrialCard) => card.mana.kind === 'land';
const isRamp = (card: TrialCard) =>
	card.mana.kind === 'rock' || card.mana.kind === 'dork' || card.mana.kind === 'ramp';

export function playGame(
	deck: TrialDeck,
	library: number[],
	opts: { onThePlay: boolean; turns: number }
): GameLog {
	const { cards, commanders } = deck;
	const log: GameLog = { landDrop: [], landsOnField: [], landsSeen: [], casts: [], keyTurn: {} };
	for (const card of cards) if (card.key) log.keyTurn[card.oracleId] = null;
	for (const card of commanders) log.keyTurn[card.oracleId] = null;

	const hand = library.slice(0, 7);
	let next = 7;
	let seen = hand.filter((i) => isLand(cards[i])).length;
	const commanderCast = commanders.map(() => false);
	const sources: Source[] = [];
	let onField = 0;

	/** Every unit of mana the battlefield makes this turn. */
	const unitsOf = (turn: number) => {
		const units: ManaUnit[] = [];
		for (const s of sources)
			if (s.from <= turn) for (let n = 0; n < s.amount; n++) units.push(s.colors);
		return units;
	};
	/** What a card just cast adds to the battlefield. */
	const resolve = (card: TrialCard, turn: number, units: ManaUnit[], used: boolean[]) => {
		const mana = card.mana;
		if (mana.kind === 'rock') {
			sources.push({ colors: mana.colors, amount: mana.amount, from: turn });
			for (let n = 0; n < mana.amount; n++) {
				units.push(mana.colors);
				used.push(false);
			}
		} else if (mana.kind === 'dork') {
			sources.push({ colors: mana.colors, amount: mana.amount, from: turn + 1 });
		} else if (mana.kind === 'ramp') {
			sources.push({ colors: deck.colors, amount: mana.lands, from: turn + 1 });
			onField += mana.lands;
		}
	};

	for (let turn = 1; turn <= opts.turns; turn++) {
		if (!(turn === 1 && opts.onThePlay) && next < library.length) {
			const drawn = library[next++];
			hand.push(drawn);
			if (isLand(cards[drawn])) seen++;
		}
		log.landsSeen.push(seen);

		// the land: the one that gives most of the colours missing, then an untapped one, then the first
		let best = -1;
		let bestScore = -1;
		const have = new Set<ManaColor>(sources.flatMap((s) => s.colors));
		const missing = new Set<ManaColor>();
		const need = (card: TrialCard) => {
			for (const pip of card.cost.pips)
				if (!pip.some((c) => have.has(c))) pip.forEach((c) => missing.add(c));
		};
		for (const i of hand) if (!isLand(cards[i])) need(cards[i]);
		commanders.forEach((c, j) => !commanderCast[j] && need(c));
		for (let h = 0; h < hand.length; h++) {
			const mana = cards[hand[h]].mana;
			if (mana.kind !== 'land') continue;
			const score = 2 * mana.colors.filter((c) => missing.has(c)).length + (mana.tapped ? 0 : 1);
			if (score > bestScore) [best, bestScore] = [h, score];
		}
		if (best >= 0) {
			const mana = cards[hand[best]].mana;
			if (mana.kind === 'land' && mana.colors.length > 0)
				sources.push({ colors: mana.colors, amount: 1, from: mana.tapped ? turn + 1 : turn });
			hand.splice(best, 1);
			onField++;
		}
		log.landDrop.push(best >= 0);

		const units = unitsOf(turn);
		const used = units.map(() => false);
		const payable = (card: TrialCard) => payWith(card.cost, units, [...used]);

		for (const [id, at] of Object.entries(log.keyTurn)) {
			if (at !== null) continue;
			const j = commanders.findIndex((c) => c.oracleId === id);
			const card =
				j >= 0 ? commanders[j] : hand.map((i) => cards[i]).find((c) => c.oracleId === id);
			if (card && payable(card)) log.keyTurn[id] = turn;
		}

		const cast: number[] = [];
		// the ramp first, cheapest first
		for (;;) {
			let pick = -1;
			for (let h = 0; h < hand.length; h++) {
				const card = cards[hand[h]];
				if (isRamp(card) && (pick < 0 || card.cmc < cards[hand[pick]].cmc) && payable(card))
					pick = h;
			}
			if (pick < 0) break;
			const card = cards[hand[pick]];
			payWith(card.cost, units, used);
			hand.splice(pick, 1);
			cast.push(card.cmc);
			resolve(card, turn, units, used);
		}
		// then the most expensive spell it can pay, again and again
		for (;;) {
			let pick = -1;
			let pickCommander = -1;
			let cmc = -1;
			for (let h = 0; h < hand.length; h++) {
				const card = cards[hand[h]];
				if (!isLand(card) && card.cmc > cmc && payable(card))
					[pick, pickCommander, cmc] = [h, -1, card.cmc];
			}
			commanders.forEach((card, j) => {
				if (!commanderCast[j] && card.cmc > cmc && payable(card))
					[pick, pickCommander, cmc] = [-1, j, card.cmc];
			});
			if (pick < 0 && pickCommander < 0) break;
			const card = pickCommander >= 0 ? commanders[pickCommander] : cards[hand[pick]];
			payWith(card.cost, units, used);
			if (pickCommander >= 0) commanderCast[pickCommander] = true;
			else hand.splice(pick, 1);
			cast.push(card.cmc);
			resolve(card, turn, units, used);
		}
		log.casts.push(cast);
		log.landsOnField.push(onField);
	}
	return log;
}
