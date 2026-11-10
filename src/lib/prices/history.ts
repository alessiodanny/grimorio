/**
 * Price history as series (spec fase 7 §3-4). The history keeps a row only when a price changes, so
 * a series is a list of steps: the value of a day is the one of the last step on or before it.
 * Dates are `YYYY-MM-DD`, values euro cents; `null` is a price that disappeared.
 */

export interface Step {
	date: string;
	value: number | null;
}

/**
 * First day of the history our own price job wrote in production (fase 10 §3): the Cardmarket rows
 * before it come from MTGJSON.
 */
export const OWN_HISTORY_SINCE = '2026-10-28';

const DAY = 86_400_000;
const time = (date: string) => Date.parse(`${date}T00:00:00Z`);

export const addDays = (date: string, days: number) =>
	new Date(time(date) + days * DAY).toISOString().slice(0, 10);

export const daysBetween = (from: string, to: string) => Math.round((time(to) - time(from)) / DAY);

/** Steps in date order, without the ones that repeat the previous value. */
export function compactSteps(steps: Step[]): Step[] {
	const sorted = [...steps].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
	return sorted.filter((s, i) => i === 0 || s.value !== sorted[i - 1].value);
}

/** The value on `date`; `undefined` before the first step. */
export function valueAt(steps: Step[], date: string): number | null | undefined {
	let value: number | null | undefined;
	for (const step of steps) {
		if (step.date > date) break;
		value = step.value;
	}
	return value;
}

/** One value per day from `from` to `to` included (`null` before the first step or with no price). */
export function sampleDaily(steps: Step[], from: string, to: string): Array<number | null> {
	const out: Array<number | null> = [];
	let i = 0;
	let value: number | null = null;
	for (let day = from; day <= to; day = addDays(day, 1)) {
		while (i < steps.length && steps[i].date <= day) value = steps[i++].value;
		out.push(value);
	}
	return out;
}

/**
 * OWN_HISTORY_SINCE when a chart starting on `from` shows Cardmarket values imported from MTGJSON,
 * for the note under it; null otherwise.
 */
export function importedNote(cardmarket: Step[], from: string | null): string | null {
	if (from === null || from >= OWN_HISTORY_SINCE) return null;
	return cardmarket.some((s) => s.value !== null && s.date < OWN_HISTORY_SINCE)
		? OWN_HISTORY_SINCE
		: null;
}

/** The whole percent of a change, without sign, as the card page and the lists both print it. */
export function percentOf(change: number): number {
	return Math.abs(Math.round(change * 100));
}

export const TREND = { windowDays: 30, minDays: 7, threshold: 0.1 } as const;

export interface Trend {
	direction: 'up' | 'down' | 'flat';
	/** (now − then) / then. */
	change: number;
	/** Days between the two values compared. */
	days: number;
}

/** Up from +10%, down from −10%, flat in between (§4). */
export function directionOf(change: number): Trend['direction'] {
	return change >= TREND.threshold ? 'up' : change <= -TREND.threshold ? 'down' : 'flat';
}

/**
 * Today's value against the one 30 days earlier, or the first one when the history is shorter but
 * covers at least 7 days (§4). Null when there is nothing to compare.
 */
export function trendOf(steps: Step[], today: string): Trend | null {
	const now = valueAt(steps, today);
	const first = steps.find((s) => s.value !== null && s.date <= today);
	if (now == null || !first) return null;
	const start = addDays(today, -TREND.windowDays);
	let then: number | null | undefined;
	let since: string;
	if (first.date <= start) {
		then = valueAt(steps, start);
		since = start;
	} else {
		then = first.value;
		since = first.date;
	}
	const days = daysBetween(since, today);
	if (then == null || then === 0 || days < TREND.minDays) return null;
	const change = (now - then) / then;
	const direction = directionOf(change);
	return { direction, change, days };
}

export type TrendSource = 'cardmarket' | 'cardtrader';

export interface PriceTrend extends Trend {
	source: TrendSource;
}

/** Cardmarket's trend when there is one, else CardTrader's. */
export function pickTrend(cardmarket: Trend | null, cardtrader: Trend | null): PriceTrend | null {
	if (cardmarket) return { ...cardmarket, source: 'cardmarket' };
	return cardtrader ? { ...cardtrader, source: 'cardtrader' } : null;
}

/**
 * The trend shown for a printing and finish (fase 7 §4, fase 10 §4): the Cardmarket trend, else the
 * CardTrader minimum. The card page uses this, the nightly `price_trends` the same `pickTrend`.
 */
export function priceTrendOf(
	cardmarket: Step[],
	cardtrader: Step[],
	today: string
): PriceTrend | null {
	return pickTrend(trendOf(cardmarket, today), trendOf(cardtrader, today));
}
