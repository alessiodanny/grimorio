import { date, numeric, pgTable, primaryKey, uuid } from 'drizzle-orm/pg-core';

/**
 * TYPING ONLY. The real table is created by the hand-written migration
 * `0001_partitions.sql` (PARTITION BY RANGE (date)); drizzle-kit cannot express
 * partitioned tables, so this file is deliberately NOT part of the drizzle-kit schema entry
 * (`tables.ts`). Keep the columns here in sync with that SQL. No FK to `printings` on purpose.
 */
export const priceSnapshots = pgTable(
	'price_snapshots',
	{
		printingId: uuid('printing_id').notNull(),
		date: date('date', { mode: 'string' }).notNull(),
		eur: numeric('eur', { mode: 'number' }),
		eurFoil: numeric('eur_foil', { mode: 'number' }),
		usd: numeric('usd', { mode: 'number' }),
		usdFoil: numeric('usd_foil', { mode: 'number' }),
		usdEtched: numeric('usd_etched', { mode: 'number' }),
		tix: numeric('tix', { mode: 'number' })
	},
	(t) => [primaryKey({ columns: [t.printingId, t.date] })]
);

export type PriceSnapshotRow = typeof priceSnapshots.$inferSelect;
export type NewPriceSnapshot = typeof priceSnapshots.$inferInsert;
