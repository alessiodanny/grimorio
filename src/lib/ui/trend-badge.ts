import { TREND, type PriceTrend } from '#lib/prices/history.ts';

/**
 * The sign next to a price in the lists (fase 10 §4.1): «▲ 12%» / «▼ 8%» from ±10%, nothing below.
 * `change` is the signed percent for the full sentence, with the minus of the card page chart.
 */
export function trendBadge(
	trend: PriceTrend | null
): { direction: 'up' | 'down'; short: string; change: string } | null {
	if (!trend || Math.abs(trend.change) < TREND.threshold) return null;
	const percent = Math.round(Math.abs(trend.change) * 100);
	return trend.change > 0
		? { direction: 'up', short: `▲ ${percent}%`, change: `+${percent}%` }
		: { direction: 'down', short: `▼ ${percent}%`, change: `−${percent}%` };
}
