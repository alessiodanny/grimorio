import { describe, expect, it } from 'vitest';
import {
	createDeckApi,
	importApi,
	meRoute,
	deletePushApi,
	moveCardApi,
	savePushApi,
	removeWishApi,
	saveWishApi,
	previewImportApi,
	recentDecksApi,
	setCardApi,
	setKeyApi,
	updateDeckApi,
	type MeContext
} from '../../src/lib/server/api/me.ts';
import { signIn } from '../../src/lib/server/auth/users.ts';
import type { Db } from '../../src/lib/server/db/client.ts';
import { buildMiniIndex } from '../unit/search/mini-index.ts';
import { withTestDb, type TestDbContext } from './setup';

const index = buildMiniIndex();
const oracle = (name: string) => index.cards.find((c) => c.name === name)!;

async function ctxFor(ctx: TestDbContext, id: string): Promise<MeContext> {
	const r = await signIn(ctx.db as Db, 'fake', { id, name: id }, null, 'Player');
	if (!('userId' in r)) throw new Error('no user');
	return { db: ctx.db as Db, index, user: { id: r.userId, displayName: id } };
}

const request = (method: string, body?: string, type = 'application/json') =>
	new Request('http://localhost/api/me/decks', {
		method,
		body,
		headers: body !== undefined ? { 'content-type': type } : {}
	});

describe('meRoute', () => {
	const echo = () => ({ status: 200, body: { ok: true } });

	it('needs a session', async () => {
		const res = await meRoute(
			{ locals: { user: null, sessionId: null }, request: request('GET') },
			echo
		);
		expect(res.status).toBe(401);
		expect(await res.json()).toEqual({
			error: { code: 'unauthorized', message: 'Accesso richiesto' }
		});
	});

	it('needs a JSON object for writes, and is never cached', async () => {
		const locals = { user: { id: 'u', displayName: 'U' }, sessionId: 's' };
		expect(
			(
				await meRoute(
					{ locals, request: request('POST', 'name=x', 'application/x-www-form-urlencoded') },
					echo
				)
			).status
		).toBe(415);
		expect((await meRoute({ locals, request: request('POST', '{nope') }, echo)).status).toBe(400);
		expect((await meRoute({ locals, request: request('POST', '[1]') }, echo)).status).toBe(400);
		const ok = await meRoute({ locals, request: request('POST', '{"a":1}') }, echo);
		expect(ok.status).toBe(200);
		expect(ok.headers.get('cache-control')).toBe('no-store');
		expect((await meRoute({ locals, request: request('DELETE') }, echo)).status).toBe(200);
	});
});

describe('deck API', () => {
	it('puts and takes key-card stars (fase 10 §6.3)', async () => {
		await withTestDb(async (ctx) => {
			const alice = await ctxFor(ctx, 'alice');
			const id = ((await createDeckApi(alice, { name: 'Stelle' })).body as { deck: { id: string } })
				.deck.id;
			const names = index.cards.slice(0, 6);
			for (const c of names)
				await setCardApi(alice, id, { board: 'main', oracleId: c.oracleId, quantity: 1 });
			expect(await setKeyApi(alice, id, { oracleId: names[0].oracleId, key: true })).toEqual({
				status: 200,
				body: { oracleId: names[0].oracleId, key: true }
			});
			expect(await setKeyApi(alice, id, { oracleId: names[0].oracleId, key: 'yes' })).toMatchObject(
				{
					status: 400,
					body: { error: { code: 'invalid' } }
				}
			);
			expect(await setKeyApi(alice, id, { oracleId: 'nope', key: true })).toMatchObject({
				status: 400
			});
			const bob = await ctxFor(ctx, 'bob');
			expect(await setKeyApi(bob, id, { oracleId: names[0].oracleId, key: true })).toMatchObject({
				status: 404
			});
			for (const c of names.slice(1, 5))
				await setKeyApi(alice, id, { oracleId: c.oracleId, key: true });
			expect(await setKeyApi(alice, id, { oracleId: names[5].oracleId, key: true })).toMatchObject({
				status: 422,
				body: { error: { code: 'limit' } }
			});
			// lands are never key cards (fase 10 §6.3: the trial page offers only spells)
			const forest = oracle('Forest');
			await setCardApi(alice, id, { board: 'main', oracleId: forest.oracleId, quantity: 10 });
			expect(await setKeyApi(alice, id, { oracleId: forest.oracleId, key: true })).toMatchObject({
				status: 400,
				body: { error: { code: 'invalid' } }
			});
			expect(
				await setKeyApi({ ...alice, index: null }, id, { oracleId: names[0].oracleId, key: false })
			).toMatchObject({ status: 503 });
			// the row the editor gets back carries the star
			expect(
				await setCardApi(alice, id, { board: 'main', oracleId: names[0].oracleId, quantity: 2 })
			).toMatchObject({ body: { row: { quantity: 2, isKey: true } } });
		});
	});

	it('creates a deck and changes its fields', async () => {
		await withTestDb(async (ctx) => {
			const alice = await ctxFor(ctx, 'alice');
			const created = await createDeckApi(alice, { name: 'Burn', format: 'modern' });
			expect(created).toMatchObject({
				status: 201,
				body: { deck: { name: 'Burn', slug: 'burn', visibility: 'private' } }
			});
			const id = (created.body as { deck: { id: string } }).deck.id;
			expect(await createDeckApi(alice, { name: '' })).toMatchObject({
				status: 400,
				body: { error: { code: 'invalid' } }
			});
			expect(
				await updateDeckApi(alice, id, { visibility: 'public', description: 'Fast.' })
			).toMatchObject({
				status: 200,
				body: { deck: { visibility: 'public', description: 'Fast.' } }
			});
			const bob = await ctxFor(ctx, 'bob');
			expect(await updateDeckApi(bob, id, { name: 'Stolen' })).toMatchObject({ status: 404 });
			expect(await updateDeckApi(alice, '../etc', { name: 'x' })).toMatchObject({ status: 404 });
			expect(await recentDecksApi(alice)).toEqual({
				status: 200,
				body: { decks: [{ id, name: 'Burn' }] }
			});
		});
	});

	it('sets cards with the facts of the row, checking card and printing', async () => {
		await withTestDb(async (ctx) => {
			const alice = await ctxFor(ctx, 'alice');
			const id = ((await createDeckApi(alice, { name: 'Burn' })).body as { deck: { id: string } })
				.deck.id;
			const bolt = oracle('Lightning Bolt');
			const printing = bolt.printings[0].id;
			const set = await setCardApi(alice, id, {
				board: 'main',
				oracleId: bolt.oracleId,
				printingId: printing,
				quantity: 4
			});
			expect(set).toMatchObject({
				status: 200,
				body: {
					row: {
						board: 'main',
						quantity: 4,
						cardName: 'Lightning Bolt',
						printingId: printing,
						card: { name: 'Lightning Bolt', types: ['instant'], printing: { id: printing } }
					}
				}
			});
			expect(
				await setCardApi(alice, id, {
					board: 'main',
					oracleId: bolt.oracleId,
					quantity: 1,
					add: true
				})
			).toMatchObject({
				body: { row: { quantity: 5 }, owned: 0 }
			});
			const goyf = oracle('Tarmogoyf');
			for (const body of [
				{ board: 'deck', oracleId: bolt.oracleId, quantity: 1 },
				{ board: 'main', oracleId: 'not-a-uuid', quantity: 1 },
				{ board: 'main', oracleId: '00000000-0000-4000-8000-000000000000', quantity: 1 },
				{ board: 'main', oracleId: bolt.oracleId, quantity: 1.5 },
				{ board: 'main', oracleId: bolt.oracleId, quantity: -1 },
				{ board: 'main', oracleId: bolt.oracleId, quantity: 0, add: true },
				{ board: 'main', oracleId: bolt.oracleId, printingId: goyf.printings[0].id, quantity: 1 }
			])
				expect((await setCardApi(alice, id, body)).status, JSON.stringify(body)).toBe(400);
			expect(
				await setCardApi(alice, id, { board: 'main', oracleId: bolt.oracleId, quantity: 251 })
			).toMatchObject({ status: 422 });
			const bob = await ctxFor(ctx, 'bob');
			expect(
				await setCardApi(bob, id, { board: 'main', oracleId: bolt.oracleId, quantity: 1 })
			).toMatchObject({ status: 404 });
			expect(
				await setCardApi({ ...alice, index: null }, id, {
					board: 'main',
					oracleId: bolt.oracleId,
					quantity: 1
				})
			).toMatchObject({
				status: 503
			});
			expect(
				await moveCardApi(alice, id, { oracleId: bolt.oracleId, from: 'main', to: 'side' })
			).toMatchObject({ status: 200 });
			expect(
				await moveCardApi(alice, id, { oracleId: bolt.oracleId, from: 'main', to: 'side' })
			).toMatchObject({ status: 404 });
		});
	});

	it('previews and imports text lists, within size and rate limits', async () => {
		await withTestDb(async (ctx) => {
			const alice = await ctxFor(ctx, 'alice');
			const id = ((await createDeckApi(alice, { name: 'Burn' })).body as { deck: { id: string } })
				.deck.id;
			const text = '4 Lightning Bolt\n2 Fulmine\n1 Nonexistent Card\n0 Shock\n\n2 Counterspell';
			const preview = await previewImportApi(alice, { text });
			expect(preview).toMatchObject({
				status: 200,
				body: {
					preview: {
						counts: { main: 6, side: 2 },
						unresolved: [{ line: 3, name: 'Nonexistent Card' }],
						errors: [{ line: 4, code: 'quantity' }]
					}
				}
			});
			expect((preview.body as { preview: object }).preview).not.toHaveProperty('cards');
			expect(await importApi(alice, id, { text })).toMatchObject({ status: 200 });
			const rows = await ctx.sql`SELECT board, quantity FROM deck_cards ORDER BY board`;
			expect(rows.map((r) => `${r.board} ${r.quantity}`)).toEqual(['main 6', 'side 2']);

			expect(await previewImportApi(alice, { text: 'x'.repeat(50 * 1024 + 1) })).toMatchObject({
				status: 413
			});
			expect(await previewImportApi(alice, {})).toMatchObject({ status: 400 });
			const bob = await ctxFor(ctx, 'bob');
			expect(await importApi(bob, id, { text })).toMatchObject({ status: 404 });

			// 30 imports per hour: alice already did one
			const now = Date.now();
			for (let i = 0; i < 29; i++)
				expect((await importApi(alice, id, { text: '1 Lightning Bolt' }, now)).status).toBe(200);
			const limited = await importApi(alice, id, { text: '1 Lightning Bolt' }, now);
			expect(limited).toMatchObject({ status: 429, body: { error: { code: 'rate_limited' } } });
			expect(Number(limited.headers?.['Retry-After'])).toBeGreaterThan(0);
		});
	});
});

describe('wishlist API (fase 10 §8)', () => {
	const wishRows = (ctx: TestDbContext) =>
		ctx.sql<
			{
				id: number;
				below_cents: number | null;
				drop_percent: number | null;
				base_cents: number | null;
				foil: boolean;
			}[]
		>`
			SELECT id, below_cents, drop_percent, base_cents, foil FROM wishlist_items ORDER BY id`;

	it('saves a card with its thresholds and the CardTrader price of now as the base', async () => {
		await withTestDb(async (ctx) => {
			const alice = await ctxFor(ctx, 'alice');
			const bolt = oracle('Lightning Bolt');
			const printing = bolt.printings.find((p) => p.finishes.includes('nonfoil'))!;
			const before = printing.ctNonfoil;
			printing.ctNonfoil = 1.25;
			try {
				const body = {
					oracleId: bolt.oracleId,
					printingId: printing.id,
					foil: false,
					below: '4,50',
					drop: ''
				};
				const saved = await saveWishApi(alice, body);
				expect(saved).toMatchObject({ status: 200, body: { id: expect.any(Number) } });
				expect(await wishRows(ctx)).toMatchObject([
					{ below_cents: 450, drop_percent: null, base_cents: 125, foil: false }
				]);
				// the same card again: the same row
				expect(await saveWishApi(alice, { ...body, below: '', drop: '20' })).toEqual(saved);
				expect(await wishRows(ctx)).toMatchObject([{ below_cents: null, drop_percent: 20 }]);
			} finally {
				printing.ctNonfoil = before;
			}
		});
	});

	it('refuses what cannot be wished for', async () => {
		await withTestDb(async (ctx) => {
			const alice = await ctxFor(ctx, 'alice');
			const bolt = oracle('Lightning Bolt');
			const atraxa = oracle("Atraxa, Praetors' Voice");
			const foilOnly = atraxa.printings.find((p) => !p.finishes.includes('nonfoil'))!;
			const base = { oracleId: bolt.oracleId, printingId: null, foil: false, below: '', drop: '' };
			for (const body of [
				{ ...base, oracleId: 'nope' },
				{ ...base, oracleId: '00000000-0000-4000-8000-000000000000' },
				{ ...base, printingId: atraxa.printings[0].id }, // a printing of another card
				{ ...base, oracleId: atraxa.oracleId, printingId: foilOnly.id }, // nonfoil does not exist
				{ ...base, foil: 'yes' },
				{ ...base, below: '0' },
				{ ...base, drop: '95' }
			])
				expect(await saveWishApi(alice, body), JSON.stringify(body)).toMatchObject({
					status: 400,
					body: { error: { code: 'invalid' } }
				});
			expect(
				await saveWishApi(alice, {
					...base,
					oracleId: atraxa.oracleId,
					printingId: foilOnly.id,
					foil: true
				})
			).toMatchObject({ status: 200 });
			expect(await saveWishApi({ ...alice, index: null }, base)).toMatchObject({ status: 503 });
		});
	});

	it("removes only one's own rows; the 201st card is over the limit", async () => {
		await withTestDb(async (ctx) => {
			const alice = await ctxFor(ctx, 'alice');
			const bob = await ctxFor(ctx, 'bob');
			const bolt = oracle('Lightning Bolt');
			const saved = await saveWishApi(alice, {
				oracleId: bolt.oracleId,
				printingId: null,
				foil: false,
				below: '',
				drop: ''
			});
			const id = (saved.body as { id: number }).id;
			expect(await removeWishApi(bob, String(id))).toMatchObject({ status: 404 });
			expect(await removeWishApi(alice, 'x')).toMatchObject({ status: 400 });
			expect(await removeWishApi(alice, String(id))).toEqual({ status: 200, body: { ok: true } });
			await ctx.sql`
				INSERT INTO wishlist_items (user_id, oracle_id, foil, card_name)
				SELECT ${alice.user.id}, gen_random_uuid(), false, 'Card ' || n FROM generate_series(1, 200) AS n`;
			expect(
				await saveWishApi(alice, {
					oracleId: bolt.oracleId,
					printingId: null,
					foil: false,
					below: '',
					drop: ''
				})
			).toMatchObject({ status: 422, body: { error: { code: 'limit' } } });
		});
	});
});

describe('push devices API (fase 10 §7.2)', () => {
	const device = (endpoint = 'https://fcm.googleapis.com/fcm/send/abc') => ({
		endpoint,
		keys: { p256dh: 'BPk', auth: 'auth' },
		locale: 'it'
	});

	it("saves a device and deletes only one's own", async () => {
		await withTestDb(async (ctx) => {
			const alice = await ctxFor(ctx, 'alice');
			const bob = await ctxFor(ctx, 'bob');
			expect(await savePushApi(alice, device())).toEqual({ status: 200, body: { ok: true } });
			const rows = () => ctx.sql<{ locale: string }[]>`SELECT locale FROM push_subscriptions`;
			expect(await rows()).toEqual([{ locale: 'it' }]);
			expect(await deletePushApi(bob, 'https://fcm.googleapis.com/fcm/send/abc')).toMatchObject({
				status: 404
			});
			expect(await deletePushApi(alice, 'https://fcm.googleapis.com/fcm/send/abc')).toEqual({
				status: 200,
				body: { ok: true }
			});
			expect(await rows()).toEqual([]);
		});
	});

	it('at most 10 devices: the oldest gives way', async () => {
		await withTestDb(async (ctx) => {
			const alice = await ctxFor(ctx, 'alice');
			for (let i = 0; i < 11; i++)
				expect(
					await savePushApi(alice, device(`https://fcm.googleapis.com/fcm/send/${i}`))
				).toMatchObject({ status: 200 });
			const rows = await ctx.sql<
				{ endpoint: string }[]
			>`SELECT endpoint FROM push_subscriptions ORDER BY id`;
			expect(rows).toHaveLength(10);
			expect(rows[0].endpoint).toBe('https://fcm.googleapis.com/fcm/send/1');
		});
	});

	it('refuses what is not a push subscription', async () => {
		await withTestDb(async (ctx) => {
			const alice = await ctxFor(ctx, 'alice');
			for (const body of [
				device('http://fcm.googleapis.com/fcm/send/abc'),
				device('https://attacker.example/collect'),
				device('https://googleapis.com.attacker.example/x'),
				device(`https://fcm.googleapis.com/${'x'.repeat(2000)}`),
				{ ...device(), keys: { p256dh: '', auth: 'a' } },
				{ ...device(), keys: undefined },
				{ ...device(), locale: 'xx' }
			])
				expect(
					await savePushApi(alice, body as never),
					JSON.stringify(body).slice(0, 80)
				).toMatchObject({
					status: 400
				});
		});
	});
});
