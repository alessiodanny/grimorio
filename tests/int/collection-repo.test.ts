import { describe, expect, it } from 'vitest';
import type { Db } from '../../src/lib/server/db/client.ts';
import {
	clearCollection,
	importItems,
	itemsOfOracle,
	listItems,
	ownedCounts,
	setItem,
	type ItemChange
} from '../../src/lib/server/collection/repo.ts';
import type { ResolvedItem } from '../../src/lib/server/collection/resolve.ts';
import { COLLECTION_LIMITS } from '../../src/lib/server/collection/limits.ts';
import { withTestDb, type TestDbContext } from './setup';

const BOLT = '11111111-1111-4111-8111-111111111111';
const RING = '22222222-2222-4222-8222-222222222222';
const BOLT_FDC = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const BOLT_M10 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const RING_TRC = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

async function user(ctx: TestDbContext, name: string) {
	const [{ id }] = await ctx.sql<
		{ id: string }[]
	>`INSERT INTO users (display_name) VALUES (${name}) RETURNING id`;
	return id;
}

const change = (over: Partial<ItemChange> = {}): ItemChange => ({
	printingId: BOLT_FDC,
	oracleId: BOLT,
	cardName: 'Lightning Bolt',
	finish: 'nonfoil',
	lang: 'en',
	condition: 'NM',
	quantity: 1,
	...over
});

const item = (over: Partial<ResolvedItem> = {}): ResolvedItem =>
	({ ...change(), line: 2, ...over }) as ResolvedItem;

const rows = async (db: Db, userId: string) =>
	(await listItems(db, userId)).map(
		(r) => `${r.cardName} ${r.finish} ${r.lang} ${r.condition} ${r.quantity}`
	);

describe('collection repository', () => {
	it('sets, adds and removes rows of their owner only', async () => {
		await withTestDb(async (ctx) => {
			const db = ctx.db as Db;
			const alice = await user(ctx, 'Alice');
			const bob = await user(ctx, 'Bob');
			expect(await setItem(db, alice, change({ quantity: 3 }))).toEqual({
				result: 'ok',
				quantity: 3
			});
			expect(await setItem(db, alice, change({ quantity: 2 }), { add: true })).toEqual({
				result: 'ok',
				quantity: 5
			});
			await setItem(db, alice, change({ finish: 'foil' }));
			await setItem(db, bob, change({ quantity: 9 }));
			expect(await rows(db, alice)).toEqual([
				'Lightning Bolt nonfoil en NM 5',
				'Lightning Bolt foil en NM 1'
			]);
			expect(await setItem(db, alice, change({ finish: 'foil', quantity: 0 }))).toEqual({
				result: 'ok',
				quantity: 0
			});
			expect(await rows(db, alice)).toEqual(['Lightning Bolt nonfoil en NM 5']);
			expect(await rows(db, bob)).toEqual(['Lightning Bolt nonfoil en NM 9']);
			expect(await setItem(db, alice, change({ quantity: 9999 }), { add: true })).toEqual({
				result: 'limit'
			});
		});
	});

	it('counts copies per card, across printings, finishes and languages', async () => {
		await withTestDb(async (ctx) => {
			const db = ctx.db as Db;
			const alice = await user(ctx, 'Alice');
			const bob = await user(ctx, 'Bob');
			await setItem(db, alice, change({ quantity: 2 }));
			await setItem(db, alice, change({ printingId: BOLT_M10, lang: 'it', quantity: 1 }));
			await setItem(
				db,
				alice,
				change({ printingId: RING_TRC, oracleId: RING, cardName: 'Sol Ring', finish: 'foil' })
			);
			await setItem(db, bob, change({ quantity: 7 }));
			expect(await ownedCounts(db, alice)).toEqual(
				new Map([
					[BOLT, 3],
					[RING, 1]
				])
			);
			expect(await ownedCounts(db, alice, [RING])).toEqual(new Map([[RING, 1]]));
			expect(await ownedCounts(db, alice, [])).toEqual(new Map());
			expect((await itemsOfOracle(db, alice, BOLT)).map((r) => r.quantity)).toEqual([2, 1]);
		});
	});

	it('imports adding to the rows there, or replacing them', async () => {
		await withTestDb(async (ctx) => {
			const db = ctx.db as Db;
			const alice = await user(ctx, 'Alice');
			await setItem(db, alice, change({ quantity: 2 }));
			await setItem(
				db,
				alice,
				change({ printingId: RING_TRC, oracleId: RING, cardName: 'Sol Ring' })
			);
			expect(
				await importItems(db, alice, [item({ quantity: 3 }), item({ condition: 'SP' })], 'add')
			).toBe('ok');
			expect(await rows(db, alice)).toEqual([
				'Lightning Bolt nonfoil en NM 5',
				'Lightning Bolt nonfoil en SP 1',
				'Sol Ring nonfoil en NM 1'
			]);
			expect(await importItems(db, alice, [item({ quantity: 9998 })], 'add')).toBe('ok');
			expect((await listItems(db, alice))[0].quantity).toBe(9999); // capped, not refused
			expect(await importItems(db, alice, [item({ lang: 'ja' })], 'replace')).toBe('ok');
			expect(await rows(db, alice)).toEqual(['Lightning Bolt nonfoil ja NM 1']);
			expect(await clearCollection(db, alice)).toBe(1);
			expect(await rows(db, alice)).toEqual([]);
		});
	});

	it('saves nothing when an import goes over the row limit', async () => {
		await withTestDb(async (ctx) => {
			const db = ctx.db as Db;
			const alice = await user(ctx, 'Alice');
			await ctx.sql`
				INSERT INTO collection_items (user_id, printing_id, oracle_id, card_name, finish, lang, quantity)
				SELECT ${alice}, gen_random_uuid(), gen_random_uuid(), 'Filler', 'nonfoil', 'en', 1
				FROM generate_series(1, ${COLLECTION_LIMITS.rowsPerUser - 1})`;
			expect(await importItems(db, alice, [item(), item({ finish: 'foil' })], 'add')).toBe('limit');
			const [{ n }] = await ctx.sql`SELECT count(*)::int AS n FROM collection_items`;
			expect(n).toBe(COLLECTION_LIMITS.rowsPerUser - 1);
			expect(await importItems(db, alice, [item()], 'add')).toBe('ok');
			expect(await setItem(db, alice, change({ finish: 'foil' }))).toEqual({ result: 'limit' });
		});
	});
});
