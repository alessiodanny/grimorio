import { beforeEach, describe, expect, it } from 'vitest';
import { checkWishlist } from '../../src/lib/server/wishlist/check.ts';
import { useSeededDb } from './seed';

const seeded = useSeededDb();
const sqlOf = () => seeded().ctx.sql;
const TODAY = '2026-11-06';
const NOW = new Date('2026-11-06T06:40:00Z');

type Printing = { id: string; oracleId: string; lang: string };

/** An oracle with an English printing and a non-English one. */
async function pair(): Promise<{ en: Printing; other: Printing }> {
	const [row] = await sqlOf()<{ en: string; other: string; oracle: string }[]>`
		SELECT e.id AS en, o.id AS other, e.oracle_id AS oracle
		FROM printings e JOIN printings o ON o.oracle_id = e.oracle_id AND o.lang <> 'en'
		WHERE e.lang = 'en' AND NOT e.digital
		ORDER BY e.id LIMIT 1`;
	return {
		en: { id: row.en, oracleId: row.oracle, lang: 'en' },
		other: { id: row.other, oracleId: row.oracle, lang: 'xx' }
	};
}

async function ct(printingId: string, min: number | null, date = TODAY, foil = false) {
	await sqlOf()`
		INSERT INTO cardtrader_prices_current (printing_id, foil, min, count, blueprint_id, date)
		VALUES (${printingId}, ${foil}, ${min}, 1, 1, ${date})
		ON CONFLICT (printing_id, foil) DO UPDATE SET min = EXCLUDED.min, date = EXCLUDED.date`;
}

async function wish(
	oracleId: string,
	printingId: string | null,
	over: { below?: number | null; drop?: number | null; base?: number | null } = {}
) {
	const [{ id: user }] = await sqlOf()<{ id: string }[]>`
		INSERT INTO users (display_name) VALUES ('w') RETURNING id`;
	const [{ id }] = await sqlOf()<{ id: number }[]>`
		INSERT INTO wishlist_items (user_id, oracle_id, printing_id, foil, card_name, below_cents, drop_percent, base_cents)
		VALUES (${user}, ${oracleId}, ${printingId}, false, 'Card', ${over.below ?? null}, ${over.drop ?? null}, ${over.base ?? null})
		RETURNING id`;
	return id;
}

const row = async (id: number) => {
	const [r] = await sqlOf()<
		{
			triggered: boolean;
			triggered_at: string | null;
			price_cents: number | null;
			base_cents: number | null;
			price_date: string | null;
		}[]
	>`SELECT triggered, triggered_at::text AS triggered_at, price_cents, base_cents, price_date::text AS price_date
		FROM wishlist_items WHERE id = ${id}`;
	// the test connection reads timestamps as text
	return { ...r, triggered_at: r.triggered_at === null ? null : new Date(r.triggered_at) };
};

describe('checkWishlist', () => {
	beforeEach(async () => {
		await sqlOf()`TRUNCATE wishlist_items, cardtrader_prices_current`;
		await sqlOf()`DELETE FROM users`;
	});

	it('fires once below the threshold, arms again above it', async () => {
		const { en } = await pair();
		const id = await wish(en.oracleId, en.id, { below: 200 });
		await ct(en.id, 150);
		expect(await checkWishlist(sqlOf(), TODAY, NOW)).toEqual({ checked: 1, fired: 1, date: TODAY });
		expect(await row(id)).toMatchObject({
			triggered: true,
			triggered_at: NOW,
			price_cents: 150,
			price_date: TODAY
		});

		// the job run again the same day: nothing fires twice
		const later = new Date('2026-11-06T09:00:00Z');
		expect(await checkWishlist(sqlOf(), TODAY, later)).toMatchObject({ fired: 0 });
		expect((await row(id)).triggered_at).toEqual(NOW);

		await ct(en.id, 300);
		await checkWishlist(sqlOf(), TODAY, later);
		expect(await row(id)).toMatchObject({ triggered: false });
		await ct(en.id, 150);
		expect(await checkWishlist(sqlOf(), TODAY, later)).toMatchObject({ fired: 1 });
	});

	it('any printing: the cheapest English printing, not a cheaper one in another language', async () => {
		const { en, other } = await pair();
		const id = await wish(en.oracleId, null, { below: 200 });
		await ct(other.id, 100);
		await ct(en.id, 250);
		expect(await checkWishlist(sqlOf(), TODAY, NOW)).toMatchObject({ fired: 0 });
		expect((await row(id)).price_cents).toBe(250);
	});

	it('any printing: never a memorabilia printing (gold borders, square corners)', async () => {
		const { en } = await pair();
		const [gold] = await sqlOf()<{ id: string; set: string; type: string }[]>`
			SELECT p.id, p.set_code AS set, s.set_type AS type FROM printings p JOIN sets s ON s.code = p.set_code
			WHERE p.oracle_id = ${en.oracleId} AND p.lang = 'en' AND p.id <> ${en.id} AND NOT p.digital
			LIMIT 1`;
		if (!gold) throw new Error('the seed needs a second English printing of the card');
		await sqlOf()`UPDATE sets SET set_type = 'memorabilia' WHERE code = ${gold.set}`;
		try {
			const id = await wish(en.oracleId, null, { below: 200 });
			await ct(gold.id, 100);
			await ct(en.id, 250);
			expect(await checkWishlist(sqlOf(), TODAY, NOW)).toMatchObject({ fired: 0 });
			expect((await row(id)).price_cents).toBe(250);
		} finally {
			await sqlOf()`UPDATE sets SET set_type = ${gold.type} WHERE code = ${gold.set}`;
		}
	});

	it('the first price after adding becomes the base of the drop', async () => {
		const { en } = await pair();
		const id = await wish(en.oracleId, en.id, { drop: 20 });
		await ct(en.id, 500);
		await checkWishlist(sqlOf(), TODAY, NOW);
		expect(await row(id)).toMatchObject({ base_cents: 500, triggered: false });
		await ct(en.id, 390);
		expect(await checkWishlist(sqlOf(), TODAY, NOW)).toMatchObject({ fired: 1 });
	});

	it('CardTrader prices not of today: nothing is checked', async () => {
		const { en } = await pair();
		const id = await wish(en.oracleId, en.id, { below: 200 });
		await ct(en.id, 150, '2026-11-05');
		expect(await checkWishlist(sqlOf(), TODAY, NOW)).toEqual({ checked: 0, fired: 0, date: null });
		expect(await row(id)).toMatchObject({ triggered: false, price_cents: null });
	});

	it('a card without printings: no price, no error, the state stays', async () => {
		const { en } = await pair();
		await ct(en.id, 150);
		const id = await wish('00000000-0000-4000-8000-00000000dead', null, { below: 200 });
		await sqlOf()`UPDATE wishlist_items SET triggered = true WHERE id = ${id}`;
		expect(await checkWishlist(sqlOf(), TODAY, NOW)).toMatchObject({ fired: 0 });
		expect(await row(id)).toMatchObject({ triggered: true, price_cents: null });
	});
});
