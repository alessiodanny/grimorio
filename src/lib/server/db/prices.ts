import { boolean, date, integer, pgTable, primaryKey, smallint, uuid } from 'drizzle-orm/pg-core';

/**
 * TYPING ONLY, like `price-snapshots.ts`. The real tables are created by the hand-written
 * migration `0005_price_history.sql` (PARTITION BY RANGE (date)), which drizzle-kit cannot express:
 * keep the columns here in sync with that SQL. They mirror the `*_current` tables of `tables.ts`,
 * with `date` in the key; only changed values are written (spec fase 2 §5.2).
 */
export const cardmarketPriceHistory = pgTable(
	'cardmarket_price_history',
	{
		idProduct: integer('id_product').notNull(),
		low: integer('low'),
		trend: integer('trend'),
		avg30: integer('avg30'),
		lowFoil: integer('low_foil'),
		trendFoil: integer('trend_foil'),
		avg30Foil: integer('avg30_foil'),
		date: date('date', { mode: 'string' }).notNull()
	},
	(t) => [primaryKey({ columns: [t.idProduct, t.date] })]
);

export const cardtraderPriceHistory = pgTable(
	'cardtrader_price_history',
	{
		printingId: uuid('printing_id').notNull(),
		foil: boolean('foil').notNull(),
		min: integer('min'),
		minZero: integer('min_zero'),
		count: smallint('count').notNull(),
		blueprintId: integer('blueprint_id').notNull(),
		date: date('date', { mode: 'string' }).notNull()
	},
	(t) => [primaryKey({ columns: [t.printingId, t.foil, t.date] })]
);
