/**
 * Usage numbers in the database (spec fase 11 §3-4): the counter's batches are added to the day's
 * totals; the owner's page reads them together with the actions other tables already record.
 */
import type postgres from 'postgres';
import { addDays } from '#lib/prices/history.ts';
import type { UsageRow } from './counter.ts';

/** Adds the batch to the totals already written (two app processes, or a retried batch, just add up). */
export async function writeUsage(sql: postgres.Sql, rows: UsageRow[]): Promise<void> {
	if (rows.length === 0) return;
	await sql`
		INSERT INTO usage_daily ${sql(rows, 'date', 'metric', 'count')}
		ON CONFLICT (date, metric) DO UPDATE SET count = usage_daily.count + EXCLUDED.count`;
}

/** Actions counted from the tables that already record them, by day of creation (UTC). */
const RECORDED = {
	signups: 'users',
	decks: 'decks',
	nl: 'nl_requests',
	scans: 'scan_requests',
	feedback: 'feedback',
	push: 'push_subscriptions'
} as const;

export type Action = 'pages' | 'search' | 'buy' | 'bots' | keyof typeof RECORDED;
export const ACTIONS: readonly Action[] = [
	'pages',
	'signups',
	'decks',
	'search',
	'nl',
	'buy',
	'scans',
	'feedback',
	'push',
	'bots'
];

export interface UsageNumbers {
	/** The days of the chart, oldest first, and the page views of each. */
	days: string[];
	pages: number[];
	/** Totals of the last 7 and 30 days, today included. */
	totals: Record<Action, { week: number; month: number }>;
	/** Page views per section, most viewed first in the last 30 days. */
	sections: Array<{ section: string; week: number; month: number }>;
}

export async function usageNumbers(
	sql: postgres.Sql,
	today: string,
	chartDays: number
): Promise<UsageNumbers> {
	const longest = Math.max(chartDays, 30);
	const from = addDays(today, -(longest - 1));
	const weekFrom = addDays(today, -6);
	const monthFrom = addDays(today, -29);

	const counted = await sql<{ date: string; metric: string; count: number }[]>`
		SELECT to_char(date, 'YYYY-MM-DD') AS date, metric, count
		FROM usage_daily WHERE date BETWEEN ${from} AND ${today}`;
	const recorded = await Promise.all(
		Object.entries(RECORDED).map(async ([action, table]) => {
			const [row] = await sql<{ week: number; month: number }[]>`
				SELECT
					count(*) FILTER (WHERE (created_at AT TIME ZONE 'UTC')::date >= ${weekFrom})::int AS week,
					count(*)::int AS month
				FROM ${sql(table)}
				WHERE (created_at AT TIME ZONE 'UTC')::date BETWEEN ${monthFrom} AND ${today}`;
			return [action as keyof typeof RECORDED, row] as const;
		})
	);

	const totals = Object.fromEntries(ACTIONS.map((a) => [a, { week: 0, month: 0 }])) as Record<
		Action,
		{ week: number; month: number }
	>;
	const sections = new Map<string, { week: number; month: number }>();
	const perDay = new Map<string, number>();
	const tally = (target: { week: number; month: number }, date: string, n: number) => {
		if (date >= monthFrom) target.month += n;
		if (date >= weekFrom) target.week += n;
	};
	for (const { date, metric, count } of counted) {
		if (metric.startsWith('page:')) {
			const section = metric.slice('page:'.length);
			if (!sections.has(section)) sections.set(section, { week: 0, month: 0 });
			tally(sections.get(section)!, date, count);
			tally(totals.pages, date, count);
			perDay.set(date, (perDay.get(date) ?? 0) + count);
		} else if (metric === 'search' || metric === 'buy' || metric === 'bots') {
			tally(totals[metric], date, count);
		}
	}
	for (const [action, row] of recorded) totals[action] = row;

	const days = Array.from({ length: chartDays }, (_, i) => addDays(today, i - chartDays + 1));
	return {
		days,
		pages: days.map((d) => perDay.get(d) ?? 0),
		totals,
		sections: [...sections]
			.map(([section, n]) => ({ section, ...n }))
			.sort((a, b) => b.month - a.month || b.week - a.week || a.section.localeCompare(b.section))
	};
}
