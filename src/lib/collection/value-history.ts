/**
 * The «Le tue carte di oggi ai prezzi di allora» line of the collection (spec fase 10 §5), for each
 * period: today's rows and quantities at the prices of every day. Pure, shared by server and tests.
 * Only the rows priced on every day of the period count: a card that gets its first price halfway
 * would otherwise look like a rise.
 */
import { percentOf } from '../prices/history.ts';
import type { Finish } from './types.ts';

export const VALUE_RANGES = [30, 90, 365] as const;
export type ValueRange = (typeof VALUE_RANGES)[number];

export interface ItemSeries {
	key: string;
	name: string;
	set: string;
	cn: string;
	finish: Finish;
	quantity: number;
	/** Cents per day of `days`, null without a price that day. */
	daily: Array<number | null>;
}

export interface Mover {
	key: string;
	name: string;
	set: string;
	cn: string;
	finish: Finish;
	/** quantity × (last − first), cents. */
	delta: number;
}

export interface PeriodView {
	from: string;
	to: string;
	days: string[];
	/** Cents per day of `days`. */
	market: number[];
	/** Copies counted (priced every day) and all copies. */
	counted: number;
	total: number;
	/** (last − first) / first of `market`; null when nothing is counted, the first is 0 or the period is one day. */
	change: number | null;
	up: Mover[];
	down: Mover[];
}

const MOVERS = 5;

/** `days` are consecutive, up to today; `firstHistoryDay` clips the longer periods. */
export function valuePeriods(
	items: ItemSeries[],
	days: string[],
	firstHistoryDay: string
): Record<ValueRange, PeriodView> {
	const total = items.reduce((n, i) => n + i.quantity, 0);
	const out = {} as Record<ValueRange, PeriodView>;
	for (const range of VALUE_RANGES) {
		let start = Math.max(0, days.length - range);
		while (start < days.length - 1 && days[start] < firstHistoryDay) start++;
		const period = days.slice(start);
		const market = period.map(() => 0);
		let counted = 0;
		const deltas: Mover[] = [];
		for (const item of items) {
			const prices = item.daily.slice(start);
			if (prices.length === 0 || prices.some((p) => p === null)) continue;
			counted += item.quantity;
			prices.forEach((p, i) => (market[i] += item.quantity * p!));
			const delta = item.quantity * (prices.at(-1)! - prices[0]!);
			if (delta !== 0) {
				const { key, name, set, cn, finish } = item;
				deltas.push({ key, name, set, cn, finish, delta });
			}
		}
		const first = market[0];
		out[range] = {
			from: period[0],
			to: period.at(-1)!,
			days: period,
			market,
			counted,
			total,
			change:
				counted > 0 && first > 0 && period.length > 1 ? (market.at(-1)! - first) / first : null,
			up: deltas
				.filter((m) => m.delta > 0)
				.sort((a, b) => b.delta - a.delta)
				.slice(0, MOVERS),
			down: deltas
				.filter((m) => m.delta < 0)
				.sort((a, b) => a.delta - b.delta)
				.slice(0, MOVERS)
		};
	}
	return out;
}

/** «▲ +4%», «▼ −12%», «→ 0%»: arrow and sign, never the colour alone (spec fase 10 §2). */
export function changeLabel(change: number): string {
	const percent = percentOf(change);
	if (percent === 0) return '→ 0%';
	return change > 0 ? `▲ +${percent}%` : `▼ −${percent}%`;
}
