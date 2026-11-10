/**
 * The statistics of the trial page (spec fase 10 §6.3): 10,000 games on the play and 10,000 on the
 * draw, from the hand of 7 without mulligans. Each shuffle is played on both sides, so the two
 * columns compare the same hands. The same seed gives the same numbers.
 */
import { playGame, type GameLog } from './game.ts';
import { seeded, shuffle } from './random.ts';
import type { TrialDeck } from './types.ts';

export const TRIAL_GAMES = 10_000;
export const TRIAL_TURNS = 10;

type Four = [number, number, number, number];

export interface KeyStats {
	oracleId: string;
	name: string;
	/** Mean turn it is at hand and can be paid, over the games where that happens within the turns. */
	meanTurn: number | null;
	/** Share of the games where that happens within the turns. */
	reached: number;
	/** Within turn 4, 5, 6. */
	by: [number, number, number];
}

export interface SideStats {
	/** A land played on every turn up to the 1st, 2nd, 3rd, 4th. */
	landEveryTurn: Four;
	/** Mean of the lands seen on turns 2, 3, 4, 5. */
	landsSeen: Four;
	/** Fewer than 3 lands on the battlefield on turn 4. */
	screw: number;
	/** 7 or more lands seen by turn 6. */
	flood: number;
	/** Turns 1–4: at least one spell cast; one whose mana value is the turn. */
	anySpell: Four;
	onCurve: Four;
	keys: KeyStats[];
}

export interface TrialStats {
	games: number;
	/** Lands in the opening hand: 0–1, 2–4, 5 or more. */
	opening: { low: number; mid: number; high: number };
	play: SideStats;
	draw: SideStats;
}

const four = (): Four => [0, 0, 0, 0];

class Side {
	landEveryTurn = four();
	landsSeen = four();
	screw = 0;
	flood = 0;
	anySpell = four();
	onCurve = four();
	keys: Array<{ sum: number; reached: number; by: [number, number, number] }>;

	constructor(private ids: string[]) {
		this.keys = ids.map(() => ({ sum: 0, reached: 0, by: [0, 0, 0] }));
	}

	add(log: GameLog) {
		for (let t = 0; t < 4; t++) {
			if (log.landDrop.slice(0, t + 1).every(Boolean)) this.landEveryTurn[t]++;
			this.landsSeen[t] += log.landsSeen[t + 1] ?? 0;
			if (log.casts[t]?.length) this.anySpell[t]++;
			if (log.casts[t]?.includes(t + 1)) this.onCurve[t]++;
		}
		if ((log.landsOnField[3] ?? 0) < 3) this.screw++;
		if ((log.landsSeen[5] ?? 0) >= 7) this.flood++;
		this.ids.forEach((id, k) => {
			const turn = log.keyTurn[id];
			if (turn === null || turn === undefined) return;
			const key = this.keys[k];
			key.sum += turn;
			key.reached++;
			for (let b = 0; b < 3; b++) if (turn <= 4 + b) key.by[b]++;
		});
	}

	stats(games: number, names: string[]): SideStats {
		const share = (n: number) => n / games;
		const shares = (xs: Four) => xs.map(share) as Four;
		return {
			landEveryTurn: shares(this.landEveryTurn),
			landsSeen: shares(this.landsSeen),
			screw: share(this.screw),
			flood: share(this.flood),
			anySpell: shares(this.anySpell),
			onCurve: shares(this.onCurve),
			keys: this.keys.map((k, i) => ({
				oracleId: this.ids[i],
				name: names[i],
				meanTurn: k.reached ? k.sum / k.reached : null,
				reached: share(k.reached),
				by: k.by.map(share) as [number, number, number]
			}))
		};
	}
}

export function simulateTrial(
	deck: TrialDeck,
	opts: { seed: number; games?: number; turns?: number }
): TrialStats {
	const games = opts.games ?? TRIAL_GAMES;
	const turns = Math.max(6, opts.turns ?? TRIAL_TURNS);
	const rng = seeded(opts.seed);
	const library = deck.cards.flatMap((c, i) => Array.from({ length: c.quantity }, () => i));
	const keyed = [...deck.commanders, ...deck.cards.filter((c) => c.key)];
	const ids = keyed.map((c) => c.oracleId);
	const play = new Side(ids);
	const draw = new Side(ids);
	const opening = { low: 0, mid: 0, high: 0 };
	for (let g = 0; g < games; g++) {
		shuffle(library, rng);
		let lands = 0;
		for (let i = 0; i < 7 && i < library.length; i++)
			if (deck.cards[library[i]].mana.kind === 'land') lands++;
		if (lands <= 1) opening.low++;
		else if (lands <= 4) opening.mid++;
		else opening.high++;
		play.add(playGame(deck, library, { onThePlay: true, turns }));
		draw.add(playGame(deck, library, { onThePlay: false, turns }));
	}
	const names = keyed.map((c) => c.name);
	return {
		games,
		opening: { low: opening.low / games, mid: opening.mid / games, high: opening.high / games },
		play: play.stats(games, names),
		draw: draw.stats(games, names)
	};
}
