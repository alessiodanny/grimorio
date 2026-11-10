import { describe, expect, it } from 'vitest';
import { deleteUser } from '../../src/lib/server/auth/users.ts';
import type { Db } from '../../src/lib/server/db/client.ts';
import {
	deleteSearch,
	listSearches,
	markSearchSeen,
	renameSearch,
	saveSearch,
	setSearchAlert
} from '../../src/lib/server/searches/repo.ts';
import { SEARCH_LIMITS } from '../../src/lib/searches/limits.ts';
import { withTestDb, type TestDbContext } from './setup';

async function user(ctx: TestDbContext, name: string) {
	const [{ id }] = await ctx.sql<
		{ id: string }[]
	>`INSERT INTO users (display_name) VALUES (${name}) RETURNING id`;
	return id;
}

describe('saved searches repository (fase 10 §9)', () => {
	it("saves, lists and changes one's own searches only", async () => {
		await withTestDb(async (ctx) => {
			const db = ctx.db as Db;
			const alice = await user(ctx, 'alice');
			const bob = await user(ctx, 'bob');
			const saved = await saveSearch(db, alice, { name: 'Draghi rossi', query: 't:dragon c:r' });
			if (saved.result !== 'ok') throw new Error('limit');
			const [row] = await listSearches(db, alice);
			expect(row).toMatchObject({
				id: saved.id,
				name: 'Draghi rossi',
				query: 't:dragon c:r',
				alert: false,
				checkedSeq: expect.any(Number),
				newCount: 0,
				newCards: []
			});

			for (const run of [
				() => renameSearch(db, bob, saved.id, 'Mio'),
				() => setSearchAlert(db, bob, saved.id, true),
				() => markSearchSeen(db, bob, saved.id),
				() => deleteSearch(db, bob, saved.id)
			])
				expect(await run()).toBe(false);
			expect(await listSearches(db, alice)).toHaveLength(1);

			expect(await renameSearch(db, alice, saved.id, 'Draghi')).toBe(true);
			expect(await setSearchAlert(db, alice, saved.id, true)).toBe(true);
			expect((await listSearches(db, alice))[0]).toMatchObject({ name: 'Draghi', alert: true });

			await ctx.sql`
				UPDATE saved_searches SET new_count = 3, new_cards = ${JSON.stringify([{ oracleId: 'x', name: 'X', set: 's', cn: '1', lang: 'en' }])}::jsonb`;
			await ctx.sql`UPDATE saved_searches SET notified_count = 3`;
			expect(await markSearchSeen(db, alice, saved.id)).toBe(true);
			const [{ notified }] = await ctx.sql<{ notified: number }[]>`
				SELECT notified_count AS notified FROM saved_searches`;
			expect(notified).toBe(0);
			expect((await listSearches(db, alice))[0]).toMatchObject({ newCount: 0, newCards: [] });

			expect(await deleteSearch(db, alice, saved.id)).toBe(true);
			expect(await listSearches(db, alice)).toEqual([]);
		});
	});

	it('at most 20 searches; they go with the account', async () => {
		await withTestDb(async (ctx) => {
			const db = ctx.db as Db;
			const alice = await user(ctx, 'alice');
			for (let i = 0; i < SEARCH_LIMITS.perUser; i++)
				expect((await saveSearch(db, alice, { name: `S${i}`, query: 't:elf' })).result).toBe('ok');
			expect(await saveSearch(db, alice, { name: 'Troppe', query: 't:elf' })).toEqual({
				result: 'limit'
			});
			await deleteUser(db, alice);
			const [{ n }] = await ctx.sql<{ n: number }[]>`SELECT count(*)::int AS n FROM saved_searches`;
			expect(n).toBe(0);
		});
	});
});
