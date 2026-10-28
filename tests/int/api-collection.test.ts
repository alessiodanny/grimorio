import { readFileSync } from 'node:fs';
import { isRedirect } from '@sveltejs/kit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	clearCollectionApi,
	collectionImportApi,
	setCollectionItemApi,
	type MeContext
} from '../../src/lib/server/api/me.ts';
import { signIn } from '../../src/lib/server/auth/users.ts';
import { listItems } from '../../src/lib/server/collection/repo.ts';
import type { Db } from '../../src/lib/server/db/client.ts';
import type { SearchIndex } from '../../src/lib/server/index/build.ts';
import { useSeededDb } from './seed';

const state = vi.hoisted(() => ({ index: null as SearchIndex | null, db: null as unknown }));
vi.mock('#lib/server/index/holder.ts', () => ({ getIndex: () => state.index }));
vi.mock('#lib/server/db/index.ts', () => ({
	get db() {
		return state.db;
	}
}));
const exportRoute = await import('../../src/routes/collection/export/+server.ts');

const seeded = useSeededDb();
let db: Db;
let index: SearchIndex;
beforeEach(() => {
	const s = seeded();
	state.index = index = s.index;
	state.db = db = s.ctx.db as Db;
});
afterEach(async () => {
	await seeded().ctx.sql`DELETE FROM users`;
});

async function ctxFor(id: string): Promise<MeContext> {
	const r = await signIn(db, 'fake', { id, name: id }, null, 'Player');
	if (!('userId' in r)) throw new Error('no user');
	return { db, index, user: { id: r.userId, displayName: id } };
}

const fixture = (name: string) =>
	readFileSync(new URL(`../fixtures/collection/${name}`, import.meta.url), 'utf8');

function upload(ctx: MeContext | null, text: string, fields: Record<string, string> = {}) {
	const form = new FormData();
	form.set('file', new File([text], 'collection.csv', { type: 'text/csv' }));
	for (const [k, v] of Object.entries(fields)) form.set(k, v);
	return collectionImportApi(
		{
			locals: { user: ctx?.user ?? null, sessionId: null },
			request: new Request('http://localhost/api/me/collection/import', {
				method: 'POST',
				body: form
			})
		},
		{ db, index }
	);
}

describe('collection API', () => {
	it('sets rows from a printing of the index, checking finish, language and condition', async () => {
		const alice = await ctxFor('alice');
		const bolt = index.cards.find((c) => c.name === 'Lightning Bolt')!;
		const plain = bolt.printings.find(
			(p) => p.finishes.length === 1 && p.finishes[0] === 'nonfoil'
		)!;
		const body = {
			oracleId: bolt.oracleId,
			printingId: plain.id,
			finish: 'nonfoil',
			lang: 'it',
			condition: 'NM',
			quantity: 2
		};
		expect(await setCollectionItemApi(alice, body)).toMatchObject({
			status: 200,
			body: { item: { quantity: 2 } }
		});
		expect(await setCollectionItemApi(alice, { ...body, quantity: 1, add: true })).toMatchObject({
			body: { item: { quantity: 3 } }
		});
		for (const bad of [
			{ ...body, finish: 'foil' },
			{ ...body, lang: 'Italian' },
			{ ...body, condition: 'LP' },
			{ ...body, quantity: -1 },
			{ ...body, printingId: index.cards.find((c) => c.name === 'Sol Ring')!.printings[0].id }
		])
			expect((await setCollectionItemApi(alice, bad)).status, JSON.stringify(bad)).toBe(400);
		expect(
			(await listItems(db, alice.user.id)).map((r) => [r.cardName, r.lang, r.quantity])
		).toEqual([['Lightning Bolt', 'it', 3]]);
		expect(await clearCollectionApi(alice)).toEqual({ status: 200, body: { removed: 1 } });
	});

	it('previews an import without saving, then saves it', async () => {
		const alice = await ctxFor('alice');
		const preview = await upload(alice, fixture('manabox.csv'));
		expect(preview.status).toBe(200);
		expect(await preview.json()).toMatchObject({
			status: 'preview',
			preview: { format: 'manabox', rows: 4, copies: 8, errors: [], warnings: [] }
		});
		expect(await listItems(db, alice.user.id)).toEqual([]);
		const saved = await upload(alice, fixture('manabox.csv'), { confirm: '1', mode: 'add' });
		expect(await saved.json()).toMatchObject({ status: 'saved' });
		await upload(alice, fixture('dragonshield.csv'), { confirm: '1', mode: 'add' });
		expect((await listItems(db, alice.user.id)).reduce((n, r) => n + r.quantity, 0)).toBe(16);
		await upload(alice, fixture('dragonshield.csv'), { confirm: '1', mode: 'replace' });
		expect((await listItems(db, alice.user.id)).reduce((n, r) => n + r.quantity, 0)).toBe(8);
	});

	it('refuses files without a session, too large, or with columns it cannot read', async () => {
		const alice = await ctxFor('alice');
		expect((await upload(null, fixture('manabox.csv'))).status).toBe(401);
		const big = await upload(alice, 'x'.repeat(10 * 1024 * 1024 + 1));
		expect(big.status).toBe(413);
		const columns = await upload(alice, 'Card,Amount Owned\nSol Ring,2');
		expect(columns.status).toBe(422);
		expect(await columns.json()).toMatchObject({
			error: { code: 'columns', columns: ['Card', 'Amount Owned'] }
		});
		const nothing = await upload(alice, 'Quantity,Name\n1,Not A Card', { confirm: '1' });
		expect(await nothing.json()).toMatchObject({ error: { code: 'empty' } });
	});

	it('exports the collection as CSV, for its owner only', async () => {
		const alice = await ctxFor('alice');
		await upload(alice, fixture('manabox.csv'), { confirm: '1' });
		const call = (user: MeContext['user'] | null, format: string) =>
			exportRoute.GET({
				locals: { user, sessionId: null },
				url: new URL(`http://x/it/collection/export?format=${format}`)
			} as never);
		const res = (await call(alice.user, 'tapped')) as Response;
		expect(res.headers.get('content-disposition')).toBe(
			'attachment; filename="tapped-collection-tapped.csv"'
		);
		expect((await res.text()).split('\n')).toHaveLength(6);
		await expect(call(null, 'tapped')).rejects.toSatisfy((err) => isRedirect(err));
		const bob = await ctxFor('bob');
		const empty = (await call(bob.user, 'tapped')) as Response;
		expect(await empty.text()).toBe(
			'Quantity,Name,Set code,Collector number,Finish,Language,Condition,Scryfall ID\n'
		);
	});
});
