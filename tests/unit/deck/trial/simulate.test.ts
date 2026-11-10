import { describe, expect, it } from 'vitest';
import { simulateTrial, TRIAL_GAMES } from '../../../../src/lib/deck/trial/simulate.ts';
import { deckOf, land, trialCard } from './helpers.ts';

const forests = (n: number) => trialCard('Forest', {}, land(['G']), { quantity: n });

/** Hypergeometric: chance of exactly `k` lands in `draws` cards from `lands` of `size`. */
function exactly(k: number, lands: number, size: number, draws: number) {
	const choose = (n: number, r: number) => {
		let out = 1;
		for (let i = 1; i <= r; i++) out = (out * (n - r + i)) / i;
		return out;
	};
	return (choose(lands, k) * choose(size - lands, draws - k)) / choose(size, draws);
}

describe('simulateTrial', () => {
	it('only lands', () => {
		const stats = simulateTrial(deckOf([forests(60)]), { seed: 1, games: 500 });
		expect(stats.games).toBe(500);
		expect(stats.opening).toEqual({ low: 0, mid: 0, high: 1 });
		for (const side of [stats.play, stats.draw]) {
			expect(side.landEveryTurn).toEqual([1, 1, 1, 1]);
			expect(side.screw).toBe(0);
			expect(side.flood).toBe(1);
			expect(side.anySpell).toEqual([0, 0, 0, 0]);
			expect(side.onCurve).toEqual([0, 0, 0, 0]);
			expect(side.keys).toEqual([]);
		}
		expect(stats.play.landsSeen).toEqual([8, 9, 10, 11]);
		expect(stats.draw.landsSeen).toEqual([9, 10, 11, 12]);
	});

	it('no lands', () => {
		const stats = simulateTrial(
			deckOf([trialCard('Shock', { '1': 1, R: 1 }, undefined, { quantity: 60 })]),
			{
				seed: 1,
				games: 500
			}
		);
		expect(stats.opening).toEqual({ low: 1, mid: 0, high: 0 });
		expect(stats.play.landEveryTurn).toEqual([0, 0, 0, 0]);
		expect(stats.play.anySpell).toEqual([0, 0, 0, 0]);
		expect(stats.play.screw).toBe(1);
		expect(stats.play.flood).toBe(0);
	});

	it('17 lands in 40 cards: the odds of the opening hand and the lands seen', () => {
		const deck = deckOf([forests(17), trialCard('Five', { '5': 1 }, undefined, { quantity: 23 })]);
		const stats = simulateTrial(deck, { seed: 2026 });
		expect(stats.games).toBe(TRIAL_GAMES);
		const mid = [2, 3, 4].reduce((sum, k) => sum + exactly(k, 17, 40, 7), 0);
		expect(Math.abs(stats.opening.mid - mid)).toBeLessThan(0.015);
		// on the draw by turn 2: 7 + 2 cards
		expect(Math.abs(stats.draw.landsSeen[0] - (9 * 17) / 40)).toBeLessThan(0.05);
	});

	it('the same seed gives the same statistics; another seed others', () => {
		const deck = deckOf([
			forests(24),
			trialCard('Two', { '1': 1, G: 1 }, undefined, { quantity: 36 })
		]);
		const a = simulateTrial(deck, { seed: 7, games: 2000 });
		expect(simulateTrial(deck, { seed: 7, games: 2000 })).toEqual(a);
		expect(simulateTrial(deck, { seed: 8, games: 2000 })).not.toEqual(a);
	});

	it('key cards: the commander by itself, starred cards; none without either', () => {
		const commander = trialCard('Commander', { '2': 1, G: 1 });
		const key = trialCard('Key', { '1': 1, G: 1 }, undefined, { key: true, quantity: 4 });
		const deck = deckOf(
			[forests(40), key, trialCard('Six', { '6': 1 }, undefined, { quantity: 55 })],
			[commander]
		);
		const stats = simulateTrial(deck, { seed: 3, games: 1000 });
		expect(stats.play.keys.map((k) => k.name)).toEqual(['Commander', 'Key']);
		const cmd = stats.play.keys[0];
		expect(cmd.reached).toBeGreaterThan(0.9);
		expect(cmd.meanTurn).toBeGreaterThanOrEqual(3);
		expect(cmd.by[0]).toBeLessThanOrEqual(cmd.by[1]);
		expect(cmd.by[1]).toBeLessThanOrEqual(cmd.by[2]);
		const plain = deckOf([forests(40), trialCard('Six', { '6': 1 }, undefined, { quantity: 20 })]);
		expect(simulateTrial(plain, { seed: 3, games: 100 }).play.keys).toEqual([]);
	});

	it('a key card never seen in time has no mean turn', () => {
		const key = trialCard('Key', { '9': 1 }, undefined, { key: true });
		const stats = simulateTrial(deckOf([forests(5), key]), { seed: 1, games: 50 });
		expect(stats.play.keys).toEqual([
			{ oracleId: key.oracleId, name: 'Key', meanTurn: null, reached: 0, by: [0, 0, 0] }
		]);
	});

	it('10,000 games on both sides of a 100-card deck in less than 700 ms', () => {
		const ramp = trialCard('Ramp', { '1': 1, G: 1 }, { kind: 'ramp', lands: 1 }, { quantity: 5 });
		const rock = trialCard(
			'Rock',
			{ '2': 1 },
			{ kind: 'rock', colors: ['C'], amount: 1 },
			{ quantity: 5 }
		);
		const islands = trialCard('Island', {}, land(['U']), { quantity: 16 });
		const spells = [1, 2, 3, 4, 5, 6].map((cmc) =>
			trialCard(`S${cmc}`, { [String(cmc - 1)]: 1, U: 1 }, undefined, {
				quantity: cmc === 6 ? 4 : 10
			})
		);
		const deck = deckOf([forests(20), islands, ramp, rock, ...spells], [], ['G', 'U']);
		expect(deck.cards.reduce((n, c) => n + c.quantity, 0)).toBe(100);
		simulateTrial(deck, { seed: 1, games: 500 }); // warm-up
		const start = performance.now();
		simulateTrial(deck, { seed: 1 });
		expect(performance.now() - start).toBeLessThan(700);
	});
});
