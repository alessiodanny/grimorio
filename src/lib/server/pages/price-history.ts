/**
 * The price history of the printing shown by the card page (spec fase 7 §3): Cardmarket trend of
 * its product and CardTrader Near Mint minimum in its language, plain and foil, as steps in cents.
 */
import { asc, eq } from 'drizzle-orm';
import { compactSteps, type Step } from '#lib/prices/history.ts';
import type { Db } from '../db/client.ts';
import { cardmarketPriceHistory, cardtraderPriceHistory } from '../db/prices.ts';
import { cardmarketPricesCurrent, cardtraderPricesCurrent } from '../db/schema.ts';

export interface PriceHistory {
	/** Date of the latest prices: the series end there. Null without any history. */
	to: string | null;
	/** First day with a value, in any series. */
	from: string | null;
	cardmarket: { normal: Step[]; foil: Step[] };
	cardtrader: { normal: Step[]; foil: Step[] };
}

export async function getPriceHistory(
	db: Db,
	printing: { id: string; cardmarketId: number | null }
): Promise<PriceHistory> {
	// all of it: a row only when a price changes, one a week after 12 months (fase 2 §5.3), so few
	// rows, and the value in force when the chart starts is always there
	const cm = cardmarketPriceHistory;
	const ct = cardtraderPriceHistory;
	const [cmRows, ctRows, cmNow, ctNow] = await Promise.all([
		printing.cardmarketId === null
			? []
			: db
					.select({ date: cm.date, trend: cm.trend, trendFoil: cm.trendFoil })
					.from(cm)
					.where(eq(cm.idProduct, printing.cardmarketId))
					.orderBy(asc(cm.date)),
		db
			.select({ date: ct.date, foil: ct.foil, min: ct.min })
			.from(ct)
			.where(eq(ct.printingId, printing.id))
			.orderBy(asc(ct.date)),
		printing.cardmarketId === null
			? []
			: db
					.select({ date: cardmarketPricesCurrent.date })
					.from(cardmarketPricesCurrent)
					.where(eq(cardmarketPricesCurrent.idProduct, printing.cardmarketId)),
		db
			.select({ date: cardtraderPricesCurrent.date })
			.from(cardtraderPricesCurrent)
			.where(eq(cardtraderPricesCurrent.printingId, printing.id))
			.limit(1)
	]);

	// a zero trend is Cardmarket's "no sales"
	const series = {
		cardmarket: {
			normal: compactSteps(cmRows.map((r) => ({ date: r.date, value: r.trend || null }))),
			foil: compactSteps(cmRows.map((r) => ({ date: r.date, value: r.trendFoil || null })))
		},
		cardtrader: {
			normal: compactSteps(
				ctRows.filter((r) => !r.foil).map((r) => ({ date: r.date, value: r.min }))
			),
			foil: compactSteps(ctRows.filter((r) => r.foil).map((r) => ({ date: r.date, value: r.min })))
		}
	};
	// a series that never had a value says nothing
	for (const source of [series.cardmarket, series.cardtrader])
		for (const finish of ['normal', 'foil'] as const)
			if (source[finish].every((s) => s.value === null)) source[finish] = [];

	const dates = [
		...series.cardmarket.normal,
		...series.cardmarket.foil,
		...series.cardtrader.normal,
		...series.cardtrader.foil
	]
		.filter((s) => s.value !== null)
		.map((s) => s.date)
		.sort();
	const latest = [...cmNow, ...ctNow].map((r) => r.date).sort();
	const to = latest.at(-1) ?? dates.at(-1) ?? null;
	return { to, from: dates[0] ?? null, ...series };
}
