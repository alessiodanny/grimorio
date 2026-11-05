/**
 * The value of every collection, saved each night by the price job (spec fase 10 §5): the «Valore
 * reale» line. The same rule as `itemValue` in SQL: the Cardmarket trend of the row's finish (plain
 * rows: the plain trend, else the foil one; a zero trend is no sale) times the copies. Users who had
 * a row before and no items now get 0, so an emptied collection does not just stop.
 */
import type postgres from 'postgres';

export async function snapshotCollectionValues(
	sql: postgres.Sql,
	today: string
): Promise<{ users: number; date: string | null }> {
	// never yesterday's prices under today's date
	const [{ date }] = await sql<{ date: string | null }[]>`
		SELECT max(date)::text AS date FROM cardmarket_prices_current`;
	if (date !== today) return { users: 0, date: null };

	const written = await sql`
		WITH ids AS (
			SELECT set_code, collector_number, min(cardmarket_id) AS id
			FROM printings WHERE cardmarket_id IS NOT NULL
			GROUP BY set_code, collector_number
		),
		priced AS (
			SELECT ci.user_id, ci.quantity,
				CASE WHEN ci.finish = 'nonfoil'
					THEN coalesce(nullif(c.trend, 0), nullif(c.trend_foil, 0))
					ELSE nullif(c.trend_foil, 0)
				END AS price
			FROM collection_items ci
			LEFT JOIN printings p ON p.id = ci.printing_id
			LEFT JOIN ids ON ids.set_code = p.set_code AND ids.collector_number = p.collector_number
			LEFT JOIN cardmarket_prices_current c ON c.id_product = coalesce(p.cardmarket_id, ids.id)
		),
		totals AS (
			SELECT user_id,
				coalesce(sum(quantity::bigint * price), 0) AS value,
				sum(quantity) AS copies,
				coalesce(sum(quantity) FILTER (WHERE price IS NULL), 0) AS missing
			FROM priced GROUP BY user_id
		),
		everyone AS (
			SELECT user_id FROM totals
			UNION
			SELECT user_id FROM collection_value_daily GROUP BY user_id
		)
		INSERT INTO collection_value_daily (user_id, date, value_cents, copies, missing)
		SELECT e.user_id, ${today}, coalesce(t.value, 0), coalesce(t.copies, 0), coalesce(t.missing, 0)
		FROM everyone e LEFT JOIN totals t ON t.user_id = e.user_id
		ON CONFLICT (user_id, date) DO UPDATE SET
			value_cents = EXCLUDED.value_cents, copies = EXCLUDED.copies, missing = EXCLUDED.missing`;
	return { users: written.count, date };
}
