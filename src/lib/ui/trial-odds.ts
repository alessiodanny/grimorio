/**
 * A probability of the trial page in number and in words (spec fase 10 §6.3): «75% (3 mani su 4)»,
 * «50% (1 partita su 2)».
 */
import { oddsOf, percentLabel } from '#lib/deck/trial/odds.ts';
import * as m from '#lib/paraglide/messages.js';
import type { Locale } from '#lib/paraglide/runtime.js';

const WORDS = {
	never: m.trial_odds_never,
	always: m.trial_odds_always,
	rare: m.trial_odds_rare,
	almost: m.trial_odds_almost
};

export function oddsText(p: number, unit: 'hands' | 'games', locale: Locale): string {
	const odds = oddsOf(p);
	const options = { locale };
	let words: string;
	if (odds.kind !== 'fraction') words = WORDS[odds.kind]({}, options);
	else if (unit === 'hands')
		words =
			odds.k === 1 ? m.trial_odds_hands_one(odds, options) : m.trial_odds_hands(odds, options);
	else
		words =
			odds.k === 1 ? m.trial_odds_games_one(odds, options) : m.trial_odds_games(odds, options);
	return m.trial_odds({ percent: percentLabel(p), words }, options);
}
