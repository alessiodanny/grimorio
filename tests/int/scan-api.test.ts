import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { MeContext } from '../../src/lib/server/api/me.ts';
import {
	scanConfirmApi,
	scanLookupApi,
	scanPhotoApi,
	scanPrintingsApi
} from '../../src/lib/server/api/scan.ts';
import { signIn } from '../../src/lib/server/auth/users.ts';
import type { Db } from '../../src/lib/server/db/client.ts';
import { createDeck } from '../../src/lib/server/deck/repo.ts';
import { createFakeReader } from '../../src/lib/server/scan/fake-reader.ts';
import { createScanService } from '../../src/lib/server/scan/service.ts';
import { buildMiniIndex } from '../unit/search/mini-index.ts';
import { withTestDb, type TestDbContext } from './setup';

const index = buildMiniIndex();
const fixture = (name: string) =>
	new Uint8Array(readFileSync(new URL(`../fixtures/scan/${name}`, import.meta.url)));
const solRing = index.cards.find((c) => c.name === 'Sol Ring')!;
const fdc = solRing.printings.find((p) => p.set === 'fdc' && p.cn === '286')!;
const trc = solRing.printings.find((p) => p.set === 'trc' && p.cn === '499')!;

async function ctxFor(ctx: TestDbContext, id = 'jace'): Promise<MeContext> {
	const r = await signIn(ctx.db as Db, 'fake', { id, name: id }, null, 'Player');
	if (!('userId' in r)) throw new Error('no user');
	return { db: ctx.db as Db, index, user: { id: r.userId, displayName: id } };
}

const service = (ctx: TestDbContext) =>
	createScanService({
		db: ctx.db as Db,
		config: { apiKey: 'k', model: 'claude-haiku-5-5', effort: 'low', dailyBudgetUsd: 1 },
		reader: createFakeReader(),
		index: () => index
	});

function upload(me: MeContext | null, bytes: Uint8Array, type = 'image/jpeg') {
	const form = new FormData();
	form.set('photo', new File([bytes], 'photo.jpg', { type }));
	return {
		locals: { user: me?.user ?? null, sessionId: me ? 's' : null },
		request: new Request('http://localhost/api/me/scan', { method: 'POST', body: form })
	};
}

const usageRows = async (ctx: TestDbContext) =>
	(await ctx.sql<{ n: number }[]>`SELECT count(*)::int AS n FROM scan_usage`)[0].n;

describe('POST /api/me/scan', () => {
	it('needs a session', async () => {
		await withTestDb(async (ctx) => {
			const res = await scanPhotoApi(upload(null, fixture('w301.jpg')), service(ctx));
			expect(res.status).toBe(401);
		});
	});

	it('is 503 when the scan is off, before reading the body', async () => {
		await withTestDb(async (ctx) => {
			const me = await ctxFor(ctx);
			const res = await scanPhotoApi(upload(me, new Uint8Array([1, 2, 3])), null);
			expect(res.status).toBe(503);
			expect((await res.json()).error.code).toBe('disabled');
		});
	});

	it('recognizes, proposes or gives up, from the photo', async () => {
		await withTestDb(async (ctx) => {
			const me = await ctxFor(ctx);
			const scan = service(ctx);
			const recognized = await scanPhotoApi(upload(me, fixture('w301.jpg')), scan);
			expect(recognized.status).toBe(200);
			expect(recognized.headers.get('cache-control')).toBe('no-store');
			expect(await recognized.json()).toMatchObject({
				status: 'recognized',
				candidate: { name: 'Sol Ring', set: 'fdc', cn: '286' }
			});
			const uncertain = await (await scanPhotoApi(upload(me, fixture('w302.jpg')), scan)).json();
			expect(uncertain.status).toBe('uncertain');
			expect(uncertain.candidates).toHaveLength(3);
			expect(await (await scanPhotoApi(upload(me, fixture('w640.jpg')), scan)).json()).toEqual({
				status: 'unrecognized',
				name: null,
				lang: null
			});
		});
	});

	it('refuses what is not a usable JPEG, without counting it', async () => {
		await withTestDb(async (ctx) => {
			const me = await ctxFor(ctx);
			const scan = service(ctx);
			const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
			const big = new Uint8Array(2_100_000);
			big.set(fixture('w301.jpg'));
			for (const [bytes, type, status, code] of [
				[png, 'image/png', 400, 'invalid'],
				[png, 'image/jpeg', 400, 'invalid'],
				[new Uint8Array(10), 'image/jpeg', 400, 'invalid'],
				[fixture('w150.jpg'), 'image/jpeg', 400, 'invalid'],
				[big, 'image/jpeg', 413, 'too-large']
			] as const) {
				const res = await scanPhotoApi(upload(me, bytes, type), scan);
				expect(res.status, `${type} ${bytes.length}`).toBe(status);
				expect((await res.json()).error.code).toBe(code);
			}
			expect(await usageRows(ctx)).toBe(0);
		});
	});

	it('refuses a body without a photo', async () => {
		await withTestDb(async (ctx) => {
			const me = await ctxFor(ctx);
			const res = await scanPhotoApi(
				{
					locals: { user: me.user, sessionId: 's' },
					request: new Request('http://localhost/api/me/scan', {
						method: 'POST',
						body: 'x',
						headers: { 'content-type': 'text/plain' }
					})
				},
				service(ctx)
			);
			expect(res.status).toBe(400);
		});
	});
});

describe('lookup and printings', () => {
	it('matches a typed name', () => {
		expect(
			scanLookupApi(index, new URLSearchParams({ name: 'sol rnig', lang: 'en' }))
		).toMatchObject({
			status: 200,
			body: { status: 'uncertain' }
		});
		expect(scanLookupApi(index, new URLSearchParams({ name: '' })).status).toBe(400);
		expect(scanLookupApi(index, new URLSearchParams({ name: 'x'.repeat(101) })).status).toBe(400);
		expect(scanLookupApi(null, new URLSearchParams({ name: 'sol ring' })).status).toBe(503);
		// an invalid language reads as English: the Italian name gets the English printings
		const lookup = scanLookupApi(
			index,
			new URLSearchParams({ name: 'anello solare', lang: 'IT!' })
		);
		expect(lookup.body).toMatchObject({ status: 'uncertain' });
		expect((lookup.body as { candidates: { lang: string }[] }).candidates[0].lang).toBe('en');
	});

	it('lists the printings of a card', () => {
		const res = scanPrintingsApi(
			index,
			new URLSearchParams({ oracleId: solRing.oracleId, lang: 'en' })
		);
		expect(res.status).toBe(200);
		expect((res.body as { candidates: unknown[] }).candidates.length).toBeGreaterThan(2);
		expect(
			scanPrintingsApi(
				index,
				new URLSearchParams({ oracleId: '00000000-0000-4000-8000-000000000000' })
			).status
		).toBe(404);
	});
});

const row = (over: Record<string, unknown> = {}) => ({
	oracleId: solRing.oracleId,
	printingId: fdc.id,
	finish: 'nonfoil',
	lang: 'en',
	condition: 'NM',
	quantity: 1,
	...over
});
const collection = (ctx: TestDbContext, userId: string) =>
	ctx.sql<
		{ printing_id: string; finish: string; lang: string; condition: string; quantity: number }[]
	>`
		SELECT printing_id, finish, lang, condition, quantity FROM collection_items
		WHERE user_id = ${userId} ORDER BY printing_id, finish`;
const main = (ctx: TestDbContext, deckId: string) =>
	ctx.sql<{ printing_id: string; quantity: number }[]>`
		SELECT printing_id, quantity FROM deck_cards WHERE deck_id = ${deckId} AND board = 'main'`;

describe('POST /api/me/scan/confirm', () => {
	it('adds the rows to the collection', async () => {
		await withTestDb(async (ctx) => {
			const me = await ctxFor(ctx);
			const res = await scanConfirmApi(me, {
				target: 'collection',
				rows: [
					row({ lang: 'it', condition: 'SP' }),
					row({ printingId: trc.id, finish: 'foil', quantity: 2 })
				]
			});
			expect(res).toMatchObject({ status: 200, body: { collection: 'ok', deck: null } });
			const rows = await collection(ctx, me.user.id);
			expect(rows).toHaveLength(2);
			expect(rows).toContainEqual({
				printing_id: fdc.id,
				finish: 'nonfoil',
				lang: 'it',
				condition: 'SP',
				quantity: 1
			});
			expect(rows).toContainEqual({
				printing_id: trc.id,
				finish: 'foil',
				lang: 'en',
				condition: 'NM',
				quantity: 2
			});
		});
	});

	it('adds the cards to the main deck, and to the collection too', async () => {
		await withTestDb(async (ctx) => {
			const me = await ctxFor(ctx);
			const deck = await createDeck(ctx.db as Db, me.user.id, { name: 'Prova' });
			if (deck === 'limit') throw new Error('limit');
			const res = await scanConfirmApi(me, {
				target: 'deck',
				deckId: deck.id,
				alsoCollection: true,
				rows: [row(), row({ printingId: trc.id, finish: 'foil' })]
			});
			expect(res).toMatchObject({ status: 200, body: { deck: 'ok', collection: 'ok' } });
			expect(await main(ctx, deck.id)).toEqual([{ printing_id: fdc.id, quantity: 2 }]);
			expect(await collection(ctx, me.user.id)).toHaveLength(2);
		});
	});

	it('refuses a finish the printing does not have, with the row number', async () => {
		await withTestDb(async (ctx) => {
			const me = await ctxFor(ctx);
			const res = await scanConfirmApi(me, {
				target: 'collection',
				rows: [row(), row({ finish: 'foil' })]
			});
			expect(res.status).toBe(400);
			expect(res.body).toMatchObject({ error: { code: 'invalid', row: 1 } });
			expect(await collection(ctx, me.user.id)).toHaveLength(0);
		});
	});

	it('refuses empty, too many and malformed requests', async () => {
		await withTestDb(async (ctx) => {
			const me = await ctxFor(ctx);
			for (const body of [
				{ target: 'collection', rows: [] },
				{ target: 'collection', rows: Array(501).fill(row()) },
				{ target: 'shelf', rows: [row()] },
				{ target: 'collection', rows: 'x' },
				{ target: 'deck', rows: [row()] },
				{ target: 'collection', rows: [row({ quantity: 0 })] },
				{ target: 'collection', rows: [row({ condition: 'XX' })] },
				{ target: 'collection', rows: [row({ lang: 'italiano' })] }
			])
				expect((await scanConfirmApi(me, body)).status, JSON.stringify(body).slice(0, 80)).toBe(
					400
				);
		});
	});

	it('finds no deck of somebody else, and leaves the collection alone', async () => {
		await withTestDb(async (ctx) => {
			const owner = await ctxFor(ctx, 'owner');
			const other = await ctxFor(ctx, 'other');
			const deck = await createDeck(ctx.db as Db, owner.user.id, { name: 'Suo' });
			if (deck === 'limit') throw new Error('limit');
			const res = await scanConfirmApi(other, {
				target: 'deck',
				deckId: deck.id,
				alsoCollection: true,
				rows: [row()]
			});
			expect(res.status).toBe(404);
			expect(await collection(ctx, other.user.id)).toHaveLength(0);
			expect(await main(ctx, deck.id)).toEqual([]);
		});
	});

	it('saves nothing when the deck would go over its limits', async () => {
		await withTestDb(async (ctx) => {
			const me = await ctxFor(ctx);
			const deck = await createDeck(ctx.db as Db, me.user.id, { name: 'Pieno' }, [
				{
					board: 'main',
					oracleId: solRing.oracleId,
					printingId: null,
					cardName: 'Sol Ring',
					quantity: 250
				}
			]);
			if (deck === 'limit') throw new Error('limit');
			const res = await scanConfirmApi(me, {
				target: 'deck',
				deckId: deck.id,
				alsoCollection: true,
				rows: [row()]
			});
			expect(res.status).toBe(422);
			expect(await collection(ctx, me.user.id)).toHaveLength(0);
		});
	});
});
