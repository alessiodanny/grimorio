/**
 * From the events of the wishlist and of the saved searches to the alert centre (spec fase 10 §7):
 * one alert per event. A threshold fires an alert when its `triggered_at` is newer than the last
 * one notified; a saved search when it has more new cards than it has already notified. Every event
 * is marked as notified even when the person turned that kind off, so turning it on again brings
 * no backlog; run again, nothing is created twice.
 */
import type postgres from 'postgres';
import type { NewCardRef, NotificationPayload } from '../db/schema.ts';

interface WishEvent {
	id: number;
	userId: string;
	name: string;
	priceCents: number | null;
	anyPrinting: boolean;
	set: string | null;
	cn: string | null;
	on: boolean;
}

interface SearchEvent {
	id: number;
	userId: string;
	name: string;
	newCount: number;
	notifiedCount: number;
	newCards: NewCardRef[];
	on: boolean;
}

export async function collectNotifications(
	sql: postgres.Sql,
	now: Date
): Promise<{ wishlist: number; searches: number; users: string[] }> {
	return sql.begin(async (tx) => {
		const wishes = await tx<WishEvent[]>`
			SELECT w.id, w.user_id AS "userId", w.card_name AS name, w.price_cents AS "priceCents",
				w.printing_id IS NULL AS "anyPrinting", p.set_code AS set, p.collector_number AS cn,
				u.alerts_wishlist AS on
			FROM wishlist_items w
			JOIN users u ON u.id = w.user_id
			LEFT JOIN printings p ON p.id = w.printing_id
			WHERE w.triggered AND w.triggered_at IS NOT NULL
				AND (w.notified_at IS NULL OR w.triggered_at > w.notified_at)
			FOR UPDATE OF w`;
		const searches = await tx<SearchEvent[]>`
			SELECT s.id, s.user_id AS "userId", s.name, s.new_count AS "newCount",
				s.notified_count AS "notifiedCount", s.new_cards AS "newCards", u.alerts_searches AS on
			FROM saved_searches s JOIN users u ON u.id = s.user_id
			WHERE s.new_count > s.notified_count
			FOR UPDATE OF s`;

		const created: Array<{ userId: string; payload: NotificationPayload }> = [];
		for (const w of wishes)
			if (w.on && w.priceCents !== null)
				created.push({
					userId: w.userId,
					payload: {
						kind: 'wishlist',
						wishId: w.id,
						name: w.name,
						priceCents: w.priceCents,
						anyPrinting: w.anyPrinting,
						set: w.anyPrinting ? null : w.set,
						cn: w.anyPrinting ? null : w.cn
					}
				});
		for (const s of searches) {
			if (!s.on) continue;
			const count = s.newCount - s.notifiedCount;
			created.push({
				userId: s.userId,
				payload: {
					kind: 'search',
					searchId: s.id,
					name: s.name,
					count,
					// the cards of this alert: the last ones added to the search
					cards: s.newCards.slice(-Math.min(count, s.newCards.length))
				}
			});
		}

		for (const c of created)
			await tx`
				INSERT INTO notifications (user_id, kind, payload, created_at)
				VALUES (${c.userId}, ${c.payload.kind}, ${JSON.stringify(c.payload)}::jsonb, ${now.toISOString()}::timestamptz)`;
		if (wishes.length)
			await tx`
				UPDATE wishlist_items SET notified_at = triggered_at
				WHERE id = ANY(${tx.array(wishes.map((w) => w.id))}::int[])`;
		if (searches.length)
			await tx`
				UPDATE saved_searches SET notified_count = new_count
				WHERE id = ANY(${tx.array(searches.map((s) => s.id))}::int[])`;

		return {
			wishlist: created.filter((c) => c.payload.kind === 'wishlist').length,
			searches: created.filter((c) => c.payload.kind === 'search').length,
			users: [...new Set(created.map((c) => c.userId))]
		};
	});
}
