import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '../../src/lib/server/db/client.ts';
import { loadIndex } from '../../src/lib/server/index/build.ts';
import { checkSavedSearches } from '../../src/lib/server/searches/check.ts';
import { useSeededDb } from './seed';

const seeded = useSeededDb();
const sqlOf = () => seeded().ctx.sql;
const dbOf = () => seeded().ctx.db as Db;
const TODAY = '2026-11-06';
const YESTERDAY = '2026-11-05';
const NOW = new Date('2026-11-06T06:50:00Z');

async function oracle(typeLike: string) {
	const [row] = await sqlOf()<{ oracle_id: string; name: string }[]>`
		SELECT oracle_id, name FROM oracle_cards WHERE type_line ILIKE ${typeLike} ORDER BY name LIMIT 1`;
	return row;
}

async function search(query: string, over: { alert?: boolean; checked?: string } = {}) {
	const [{ id: user }] = await sqlOf()<{ id: string }[]>`
		INSERT INTO users (display_name) VALUES ('s') RETURNING id`;
	const [{ id }] = await sqlOf()<{ id: number }[]>`
		INSERT INTO saved_searches (user_id, name, query, alert, checked_through)
		VALUES (${user}, 'Ricerca', ${query}, ${over.alert ?? true}, ${over.checked ?? YESTERDAY})
		RETURNING id`;
	return id;
}

const row = async (id: number) => {
	const [r] = await sqlOf()<
		{
			new_count: number;
			new_cards: Array<{ name: string; set: string; cn: string }>;
			new_at: string | null;
			checked_through: string;
		}[]
	>`SELECT new_count, new_cards, new_at::text AS new_at, checked_through::text AS checked_through
		FROM saved_searches WHERE id = ${id}`;
	return r;
};

const seen = (oracleId: string, day: string | null) => sqlOf()`
	UPDATE oracle_first_seen SET first_seen = ${day} WHERE oracle_id = ${oracleId}`;

describe('checkSavedSearches (fase 10 §9)', () => {
	beforeEach(async () => {
		await sqlOf()`DELETE FROM users`;
		await sqlOf()`UPDATE oracle_first_seen SET first_seen = NULL`;
	});

	it('finds the new cards of the searches with the alert, once', async () => {
		const dragon = await oracle('%dragon%');
		await seen(dragon.oracle_id, TODAY);
		const on = await search('t:dragon');
		const off = await search('t:dragon', { alert: false });
		expect(await checkSavedSearches(dbOf(), sqlOf(), TODAY, { now: NOW })).toEqual({
			newOracles: 1,
			searches: 1,
			found: 1
		});
		expect(await row(on)).toMatchObject({
			new_count: 1,
			new_cards: [{ name: dragon.name, set: expect.any(String), cn: expect.any(String) }],
			checked_through: TODAY
		});
		expect((await row(on)).new_at).not.toBeNull();
		expect(await row(off)).toMatchObject({ new_count: 0, checked_through: YESTERDAY });

		// run again the same day: nothing counted twice
		await checkSavedSearches(dbOf(), sqlOf(), TODAY, { now: NOW });
		expect((await row(on)).new_count).toBe(1);
	});

	it('a reprint of an old card is not new', async () => {
		// every oracle is «already seen» (NULL): a new printing of one of them changes nothing
		const id = await search('t:dragon');
		expect(await checkSavedSearches(dbOf(), sqlOf(), TODAY, { now: NOW })).toMatchObject({
			found: 0
		});
		expect(await row(id)).toMatchObject({ new_count: 0, checked_through: TODAY });
	});

	it('after a night without the check, the cards of that night are still found', async () => {
		const dragon = await oracle('%dragon%');
		await seen(dragon.oracle_id, YESTERDAY);
		const id = await search('t:dragon', { checked: '2026-11-04' });
		await checkSavedSearches(dbOf(), sqlOf(), TODAY, { now: NOW });
		expect((await row(id)).new_count).toBe(1);
	});

	it('cards that came before the search was saved, or before its last check, are not new for it', async () => {
		const dragon = await oracle('%dragon%');
		await seen(dragon.oracle_id, YESTERDAY);
		const id = await search('t:dragon', { checked: YESTERDAY });
		await checkSavedSearches(dbOf(), sqlOf(), TODAY, { now: NOW });
		expect((await row(id)).new_count).toBe(0);
	});

	it('a broken search is skipped, the others are checked', async () => {
		const dragon = await oracle('%dragon%');
		await seen(dragon.oracle_id, TODAY);
		const broken = await search('t:(');
		const fine = await search('t:dragon');
		expect(await checkSavedSearches(dbOf(), sqlOf(), TODAY, { now: NOW })).toMatchObject({
			found: 1
		});
		expect(await row(broken)).toMatchObject({ new_count: 0, checked_through: TODAY });
		expect((await row(fine)).new_count).toBe(1);
	});

	it('no new card: no index is built', async () => {
		await search('t:dragon');
		const load = vi.fn(loadIndex);
		await checkSavedSearches(dbOf(), sqlOf(), TODAY, { now: NOW, load });
		expect(load).not.toHaveBeenCalled();
	});
});
