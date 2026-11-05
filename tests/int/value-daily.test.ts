import { beforeEach, describe, expect, it } from 'vitest';
import { clearCollection, listItems, setItem } from '../../src/lib/server/collection/repo.ts';
import { collectionTotals } from '../../src/lib/server/collection/value.ts';
import { snapshotCollectionValues } from '../../src/lib/server/collection/value-daily.ts';
import { loadIndex } from '../../src/lib/server/index/build.ts';
import { useSeededDb } from './seed';

const seeded = useSeededDb();
const TODAY = '2026-11-05';
const sqlOf = () => seeded().ctx.sql;

async function newUser(name: string): Promise<string> {
	const [{ id }] = await sqlOf()<{ id: string }[]>`
		INSERT INTO users (display_name) VALUES (${name}) RETURNING id`;
	return id;
}

type Printing = { id: string; oracleId: string; name: string; product: number | null };

async function printings() {
	const sql = sqlOf();
	const [a] = await sql<Printing[]>`
		SELECT p.id, p.oracle_id AS "oracleId", o.name, p.cardmarket_id AS product
		FROM printings p JOIN oracle_cards o ON o.oracle_id = p.oracle_id
		WHERE p.cardmarket_id IS NOT NULL AND p.lang = 'en' ORDER BY p.id LIMIT 1`;
	// a non-English printing without cardmarket_id: the product of the same set and number
	const [b] = await sql<Printing[]>`
		SELECT o2.id, o2.oracle_id AS "oracleId", oc.name, e.cardmarket_id AS product
		FROM printings o2
		JOIN printings e ON e.set_code = o2.set_code AND e.collector_number = o2.collector_number
		JOIN oracle_cards oc ON oc.oracle_id = o2.oracle_id
		WHERE o2.lang <> 'en' AND o2.cardmarket_id IS NULL AND e.cardmarket_id IS NOT NULL
			AND e.cardmarket_id <> ${a.product}
		ORDER BY o2.id LIMIT 1`;
	const [c] = await sql<Printing[]>`
		SELECT p.id, p.oracle_id AS "oracleId", o.name, p.cardmarket_id AS product
		FROM printings p JOIN oracle_cards o ON o.oracle_id = p.oracle_id
		WHERE p.cardmarket_id IS NOT NULL AND p.cardmarket_id NOT IN (${a.product}, ${b.product})
		ORDER BY p.id LIMIT 1`;
	return { a, b, c };
}

async function add(userId: string, p: Printing, finish: 'nonfoil' | 'foil', quantity: number) {
	await setItem(seeded().ctx.db, userId, {
		printingId: p.id,
		oracleId: p.oracleId,
		cardName: p.name,
		finish,
		lang: 'en',
		condition: 'NM',
		quantity
	});
}

async function prices(date: string) {
	const { a, b } = await printings();
	await sqlOf()`DELETE FROM cardmarket_prices_current`;
	await sqlOf()`
		INSERT INTO cardmarket_prices_current (id_product, low, trend, low_foil, trend_foil, date)
		VALUES (${a.product}, 100, 150, 350, 400, ${date}),
			(${b.product}, 100, 0, 250, 300, ${date})`;
}

const rows = (userId: string) => sqlOf()`
	SELECT date::text AS date, value_cents::int AS value, copies, missing
	FROM collection_value_daily WHERE user_id = ${userId} ORDER BY date`;

describe('snapshotCollectionValues', () => {
	beforeEach(async () => {
		await sqlOf()`TRUNCATE collection_value_daily, collection_items, cardmarket_prices_current`;
	});

	it('the value of the collection page, with copies and copies without a price', async () => {
		const { a, b, c } = await printings();
		const user = await newUser('valori');
		await add(user, a, 'nonfoil', 2); // 2 × 1,50
		await add(user, a, 'foil', 1); // 4,00
		await add(user, b, 'nonfoil', 1); // trend 0 → the foil trend, 3,00
		await add(user, c, 'nonfoil', 3); // no current price
		await prices(TODAY);

		expect(await snapshotCollectionValues(sqlOf(), TODAY)).toEqual({ users: 1, date: TODAY });
		expect(await rows(user)).toEqual([{ date: TODAY, value: 1000, copies: 7, missing: 3 }]);

		const totals = collectionTotals(
			await loadIndex(seeded().ctx.db),
			await listItems(seeded().ctx.db, user)
		);
		expect(Math.round(totals.cm * 100)).toBe(1000);
		expect(totals.missingPrice).toBe(3);
	});

	it('an emptied collection gets 0 the next night', async () => {
		const { a } = await printings();
		const user = await newUser('svuota');
		await add(user, a, 'nonfoil', 1);
		await prices('2026-11-04');
		await snapshotCollectionValues(sqlOf(), '2026-11-04');
		await clearCollection(seeded().ctx.db, user);
		await prices(TODAY);
		await snapshotCollectionValues(sqlOf(), TODAY);
		expect(await rows(user)).toEqual([
			{ date: '2026-11-04', value: 150, copies: 1, missing: 0 },
			{ date: TODAY, value: 0, copies: 0, missing: 0 }
		]);
	});

	it('Cardmarket prices not of today: nothing written', async () => {
		const { a } = await printings();
		const user = await newUser('ieri');
		await add(user, a, 'nonfoil', 1);
		await prices('2026-11-04');
		expect(await snapshotCollectionValues(sqlOf(), TODAY)).toEqual({ users: 0, date: null });
		expect(await rows(user)).toEqual([]);
	});

	it('a second run the same day replaces the row', async () => {
		const { a } = await printings();
		const user = await newUser('due volte');
		await add(user, a, 'nonfoil', 1);
		await prices(TODAY);
		await snapshotCollectionValues(sqlOf(), TODAY);
		await add(user, a, 'nonfoil', 3);
		await snapshotCollectionValues(sqlOf(), TODAY);
		expect(await rows(user)).toEqual([{ date: TODAY, value: 450, copies: 3, missing: 0 }]);
	});
});
