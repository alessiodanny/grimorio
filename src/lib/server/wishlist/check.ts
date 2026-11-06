/**
 * The nightly check of the wishlist (spec fase 10 §8, §7.4): after the prices, the CardTrader Near
 * Mint minimum of every row against its thresholds. A threshold fires once (`triggered_at`) and is
 * armed again when it turns false; run again the same day, nothing fires twice. Only with
 * today's CardTrader prices: never on yesterday's.
 */
import type postgres from 'postgres';
import { nextAlert } from '#lib/wishlist/rules.ts';

interface Row {
	id: number;
	triggered: boolean;
	baseCents: number | null;
	belowCents: number | null;
	dropPercent: number | null;
	price: number | null;
}

export async function checkWishlist(
	sql: postgres.Sql,
	today: string,
	now: Date = new Date()
): Promise<{ checked: number; fired: number; date: string | null }> {
	const [{ latest }] = await sql<{ latest: string | null }[]>`
		SELECT max(date)::text AS latest FROM cardtrader_prices_current`;
	if (latest !== today) return { checked: 0, fired: 0, date: null };

	// «this printing»: its own price; «any printing»: the cheapest English paper printing (§8)
	const rows = await sql<Row[]>`
		SELECT w.id, w.triggered, w.base_cents AS "baseCents", w.below_cents AS "belowCents",
			w.drop_percent AS "dropPercent",
			CASE WHEN w.printing_id IS NOT NULL THEN (
				SELECT c.min FROM cardtrader_prices_current c
				WHERE c.printing_id = w.printing_id AND c.foil = w.foil
			) ELSE (
				SELECT min(c.min) FROM printings p
				JOIN cardtrader_prices_current c ON c.printing_id = p.id AND c.foil = w.foil
				JOIN sets s ON s.code = p.set_code
				WHERE p.oracle_id = w.oracle_id AND p.lang = 'en' AND NOT p.digital
					-- those the index hides: memorabilia, tokens, playtest cards (as wishPrice)
					AND s.set_type NOT IN ('memorabilia', 'token') AND NOT 'playtest' = ANY(p.promo_types)
			) END AS price
		FROM wishlist_items w`;
	if (rows.length === 0) return { checked: 0, fired: 0, date: today };

	const next = rows.map((r) => ({ id: r.id, price: r.price, ...nextAlert(r, r.price) }));
	await sql.begin(async (tx) => {
		await tx`
			UPDATE wishlist_items w SET
				price_cents = u.price,
				price_date = ${today},
				base_cents = u.base,
				triggered = u.triggered,
				triggered_at = CASE WHEN u.fires THEN ${now.toISOString()}::timestamptz ELSE w.triggered_at END
			FROM unnest(
				${tx.array(next.map((n) => n.id))}::int[],
				${tx.array(next.map((n) => n.price))}::int[],
				${tx.array(next.map((n) => n.baseCents))}::int[],
				${tx.array(next.map((n) => n.triggered))}::boolean[],
				${tx.array(next.map((n) => n.fires))}::boolean[]
			) AS u(id, price, base, triggered, fires)
			WHERE w.id = u.id`;
	});
	return { checked: rows.length, fired: next.filter((n) => n.fires).length, date: today };
}
