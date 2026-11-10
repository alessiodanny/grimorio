import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '../../src/lib/server/db/client.ts';
import { recordFirstSeen } from '../../src/lib/server/import/first-seen.ts';
import { loadIndex } from '../../src/lib/server/index/build.ts';
import { checkSavedSearches } from '../../src/lib/server/searches/check.ts';
import { newCardsFor } from '../../src/lib/server/searches/new-cards.ts';
import { saveSearch, setSearchAlert } from '../../src/lib/server/searches/repo.ts';
import { useSeededDb } from './seed';

const seeded = useSeededDb();
const sqlOf = () => seeded().ctx.sql;
const dbOf = () => seeded().ctx.db as Db;
const TODAY = '2026-11-06';
const NOW = new Date('2026-11-06T06:50:00Z');

async function oracle(typeLike: string) {
	const [row] = await sqlOf()<{ oracle_id: string; name: string }[]>`
		SELECT oracle_id, name FROM oracle_cards WHERE type_line ILIKE ${typeLike} ORDER BY name LIMIT 1`;
	return row;
}

/** The import sees this card for the first time (as a later import would record it). */
async function arrives(oracleId: string) {
	await sqlOf()`DELETE FROM oracle_first_seen WHERE oracle_id = ${oracleId}`;
	expect(await recordFirstSeen(sqlOf(), TODAY)).toMatchObject({ added: 1, baseline: false });
}

/** A search saved as the page saves it, alert on. */
async function search(query: string, alert = true) {
	const [{ id: user }] = await sqlOf()<{ id: string }[]>`
		INSERT INTO users (display_name) VALUES ('s') RETURNING id`;
	const saved = await saveSearch(dbOf(), user, { name: 'Ricerca', query });
	if (saved.result !== 'ok') throw new Error('limit');
	if (alert) await setSearchAlert(dbOf(), user, saved.id, true);
	return { id: saved.id, user };
}

const row = async (id: number) => {
	const [r] = await sqlOf()<
		{
			new_count: number;
			new_cards: Array<{ name: string; set: string; cn: string }>;
			new_at: string | null;
		}[]
	>`SELECT new_count, new_cards, new_at::text AS new_at FROM saved_searches WHERE id = ${id}`;
	return r;
};
const check = () => checkSavedSearches(dbOf(), sqlOf(), { now: NOW });

describe('checkSavedSearches (fase 10 §9)', () => {
	beforeEach(async () => {
		await sqlOf()`DELETE FROM users`;
	});

	it('finds the cards that arrive after the search was saved, once', async () => {
		const dragon = await oracle('%dragon%');
		const on = await search('t:dragon');
		const off = await search('t:dragon', false);
		await arrives(dragon.oracle_id);
		expect(await check()).toMatchObject({ newOracles: 1, searches: 1, found: 1 });
		expect(await row(on.id)).toMatchObject({
			new_count: 1,
			new_cards: [{ name: dragon.name, set: expect.any(String), cn: expect.any(String) }]
		});
		expect((await row(on.id)).new_at).not.toBeNull();
		expect((await row(off.id)).new_count).toBe(0);
		// run again: nothing counted twice
		await check();
		expect((await row(on.id)).new_count).toBe(1);
	});

	it('a card the import records after the check, the same day, is found the next time', async () => {
		const dragon = await oracle('%dragon%');
		const s = await search('t:dragon');
		await check(); // the prices job ran first …
		await arrives(dragon.oracle_id); // … then the import was run again by hand
		await check();
		expect((await row(s.id)).new_count).toBe(1);
	});

	it('a reprint of an old card is not new', async () => {
		const dragon = await oracle('%dragon%');
		const s = await search('t:dragon');
		await sqlOf()`
			INSERT INTO printings
			SELECT (jsonb_populate_record(NULL::printings, to_jsonb(p)
				|| jsonb_build_object('id', gen_random_uuid(), 'collector_number', p.collector_number || 'r'))).*
			FROM printings p WHERE p.oracle_id = ${dragon.oracle_id} LIMIT 1`;
		expect(await recordFirstSeen(sqlOf(), TODAY)).toMatchObject({ added: 0 });
		expect(await check()).toMatchObject({ found: 0 });
		expect((await row(s.id)).new_count).toBe(0);
	});

	it('turning the alert on later does not report the cards that came while it was off', async () => {
		const dragon = await oracle('%dragon%');
		const s = await search('t:dragon', false);
		await arrives(dragon.oracle_id);
		await setSearchAlert(dbOf(), s.user, s.id, true);
		expect(await check()).toMatchObject({ found: 0 });
	});

	it('a search full of unseen cards keeps the newest 20', async () => {
		const dragon = await oracle('%dragon%');
		const s = await search('t:dragon');
		const old = Array.from({ length: 18 }, (_, i) => ({
			oracleId: `old${i}`,
			name: `Old ${i}`,
			set: 's',
			cn: String(i),
			lang: 'en'
		}));
		await sqlOf()`UPDATE saved_searches SET new_count = 18, new_cards = ${JSON.stringify(old)}::jsonb WHERE id = ${s.id}`;
		await arrives(dragon.oracle_id);
		const fresh = Array.from({ length: 5 }, (_, i) => ({
			oracleId: `new${i}`,
			name: `New ${i}`,
			set: 's',
			cn: String(i),
			lang: 'en'
		}));
		const find = () => ({ count: 5, cards: fresh });
		await checkSavedSearches(dbOf(), sqlOf(), { now: NOW, find });
		const [r] = await sqlOf()<{ new_count: number; new_cards: Array<{ oracleId: string }> }[]>`
			SELECT new_count, new_cards FROM saved_searches WHERE id = ${s.id}`;
		expect(r.new_count).toBe(23);
		expect(r.new_cards).toHaveLength(20);
		expect(r.new_cards.slice(-5).map((c) => c.oracleId)).toEqual(fresh.map((c) => c.oracleId));
	});

	it('a broken search, or one that throws, is skipped; the others are checked', async () => {
		const dragon = await oracle('%dragon%');
		const broken = await search('t:(');
		const throwing = await search('t:dragon c:r');
		const fine = await search('t:dragon');
		await arrives(dragon.oracle_id);
		const find = vi.fn(
			(index: Parameters<typeof newCardsFor>[0], query: string, only?: ReadonlySet<string>) => {
				if (query === 't:dragon c:r') throw new Error('boom');
				return newCardsFor(index, query, only);
			}
		);
		expect(await checkSavedSearches(dbOf(), sqlOf(), { now: NOW, find })).toMatchObject({
			found: 1
		});
		expect((await row(broken.id)).new_count).toBe(0);
		expect((await row(throwing.id)).new_count).toBe(0);
		expect((await row(fine.id)).new_count).toBe(1);
	});

	it('no new card: no index is built', async () => {
		await search('t:dragon');
		const load = vi.fn(loadIndex);
		await checkSavedSearches(dbOf(), sqlOf(), { now: NOW, load });
		expect(load).not.toHaveBeenCalled();
	});
});
