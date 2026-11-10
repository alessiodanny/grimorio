import { beforeEach, describe, expect, it } from 'vitest';
import { addDays } from '../../src/lib/prices/history.ts';
import { listItems, setItem } from '../../src/lib/server/collection/repo.ts';
import { ensureMonthPartitions } from '../../src/lib/server/import/partitions.ts';
import { loadIndex } from '../../src/lib/server/index/build.ts';
import { collectionValue } from '../../src/lib/server/pages/collection-value.ts';
import { useSeededDb } from './seed';

const seeded = useSeededDb();
const TO = '2026-11-05';
const sqlOf = () => seeded().ctx.sql;

type Printing = { id: string; oracleId: string; name: string; product: number };

async function twoPrintings(): Promise<[Printing, Printing]> {
	const rows = await sqlOf()<Printing[]>`
		SELECT p.id, p.oracle_id AS "oracleId", o.name, p.cardmarket_id AS product
		FROM printings p JOIN oracle_cards o ON o.oracle_id = p.oracle_id
		WHERE p.cardmarket_id IS NOT NULL AND p.lang = 'en' ORDER BY p.id LIMIT 2`;
	return [rows[0], rows[1]];
}

async function newUser(): Promise<string> {
	const [{ id }] = await sqlOf()<{ id: string }[]>`
		INSERT INTO users (display_name) VALUES ('valore') RETURNING id`;
	return id;
}

async function add(user: string, p: Printing, finish: 'nonfoil' | 'foil', quantity: number) {
	await setItem(seeded().ctx.db, user, {
		printingId: p.id,
		oracleId: p.oracleId,
		cardName: p.name,
		finish,
		lang: 'en',
		condition: 'NM',
		quantity
	});
}

describe('collectionValue', () => {
	beforeEach(async () => {
		await sqlOf()`TRUNCATE collection_items, collection_value_daily, cardmarket_price_history,
			cardmarket_prices_current`;
		for (const month of ['2026-09-01', '2026-10-01', '2026-11-01'])
			await ensureMonthPartitions(sqlOf(), month, 'cardmarket_price_history');
	});

	it('the market line from the history, the real line from the nightly values', async () => {
		const [a, b] = await twoPrintings();
		const user = await newUser();
		await add(user, a, 'nonfoil', 2);
		await add(user, a, 'foil', 1);
		await add(user, b, 'nonfoil', 1); // no history: out of the count
		await sqlOf()`
			INSERT INTO cardmarket_price_history (id_product, trend, trend_foil, date)
			VALUES (${a.product}, 100, 400, '2026-09-20'), (${a.product}, 150, 500, '2026-10-25')`;
		await sqlOf()`
			INSERT INTO cardmarket_prices_current (id_product, trend, trend_foil, date)
			VALUES (${a.product}, 150, 500, ${TO}), (${b.product}, 900, NULL, ${TO})`;
		await sqlOf()`
			INSERT INTO collection_value_daily (user_id, date, value_cents, copies, missing)
			VALUES (${user}, '2026-11-04', 1700, 4, 0), (${user}, ${TO}, 1700, 4, 0)`;

		const index = await loadIndex(seeded().ctx.db);
		const view = (await collectionValue(
			sqlOf(),
			index,
			user,
			await listItems(seeded().ctx.db, user)
		))!;
		expect(view.today).toBe(2 * 150 + 500 + 900);
		expect(view.realSince).toBe('2026-11-04');

		const p30 = view.periods[30];
		expect(p30.to).toBe(TO);
		expect(p30.from).toBe(addDays(TO, -29));
		expect(p30.market[0]).toBe(2 * 100 + 400); // 2026-10-07: the 2026-09-20 row still in force
		expect(p30.market.at(-1)).toBe(2 * 150 + 500);
		expect(p30.counted).toBe(3);
		expect(p30.total).toBe(4);
		expect(p30.real.at(-1)).toBe(1700);
		expect(p30.real.at(-2)).toBe(1700);
		expect(p30.real.at(-3)).toBeNull();
		// the history starts on 2026-09-20: the 90 and 365 days periods start there
		expect(view.periods[365].from).toBe('2026-09-20');
	});

	it('one mover per printing and finish, whatever the language or condition', async () => {
		const [a] = await twoPrintings();
		const user = await newUser();
		await add(user, a, 'nonfoil', 1);
		await setItem(seeded().ctx.db, user, {
			printingId: a.id,
			oracleId: a.oracleId,
			cardName: a.name,
			finish: 'nonfoil',
			lang: 'en',
			condition: 'SP',
			quantity: 2
		});
		await sqlOf()`
			INSERT INTO cardmarket_price_history (id_product, trend, date)
			VALUES (${a.product}, 100, '2026-09-20'), (${a.product}, 150, '2026-10-25')`;
		await sqlOf()`
			INSERT INTO cardmarket_prices_current (id_product, trend, date) VALUES (${a.product}, 150, ${TO})`;
		const index = await loadIndex(seeded().ctx.db);
		const view = (await collectionValue(
			sqlOf(),
			index,
			user,
			await listItems(seeded().ctx.db, user)
		))!;
		expect(view.periods[30].up).toEqual([
			{
				key: `${a.id}:nonfoil`,
				name: a.name,
				set: expect.any(String),
				cn: expect.any(String),
				finish: 'nonfoil',
				delta: 150
			}
		]);
	});

	it('computed once per collection and price update: paging and filters reuse it', async () => {
		const [a] = await twoPrintings();
		const user = await newUser();
		await add(user, a, 'nonfoil', 1);
		await sqlOf()`
			INSERT INTO cardmarket_prices_current (id_product, trend, date) VALUES (${a.product}, 150, ${TO})`;
		await sqlOf()`
			INSERT INTO cardmarket_price_history (id_product, trend, date) VALUES (${a.product}, 150, ${TO})`;
		const index = await loadIndex(seeded().ctx.db);
		const items = () => listItems(seeded().ctx.db, user);
		const first = await collectionValue(sqlOf(), index, user, await items());
		expect(await collectionValue(sqlOf(), index, user, await items())).toBe(first);
		// the collection changed: worked out again
		await add(user, a, 'nonfoil', 2);
		const changed = await collectionValue(sqlOf(), index, user, await items());
		expect(changed).not.toBe(first);
		expect(changed!.today).toBe(300);
		// the prices changed (a new index): worked out again
		expect(
			await collectionValue(sqlOf(), await loadIndex(seeded().ctx.db), user, await items())
		).not.toBe(changed);
	});

	it('null for an empty collection or without current prices', async () => {
		const user = await newUser();
		const index = await loadIndex(seeded().ctx.db);
		expect(await collectionValue(sqlOf(), index, user, [])).toBeNull();
		const [a] = await twoPrintings();
		await add(user, a, 'nonfoil', 1);
		expect(
			await collectionValue(sqlOf(), index, user, await listItems(seeded().ctx.db, user))
		).toBeNull();
	});
});
