import { describe, expect, it } from 'vitest';
import { createCardTraderClient } from '../../../src/lib/server/prices/cardtrader-client.ts';

interface Call {
	url: string;
	headers: Headers;
	at: number;
}

function fakeFetch(respond: (call: Call, n: number) => Response) {
	const calls: Call[] = [];
	const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const call = { url: String(input), headers: new Headers(init?.headers), at: performance.now() };
		calls.push(call);
		return respond(call, calls.length);
	}) as typeof fetch;
	return { calls, fetchImpl };
}

const json = (body: unknown, status = 200) =>
	new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const API = 'https://api.cardtrader.com/api/v2';
const TOKEN = 'secret-token-123';
const client = (fetchImpl: typeof fetch, minIntervalMs = 0) =>
	createCardTraderClient({ token: TOKEN, fetchImpl, minIntervalMs, retryBaseMs: 1 });

const product = (over: Record<string, unknown> = {}) => ({
	id: 1,
	blueprint_id: 10,
	name_en: 'Lightning Bolt',
	quantity: 2,
	price: { cents: 150, currency: 'EUR' },
	description: '',
	graded: false,
	on_vacation: false,
	properties_hash: {
		condition: 'Near Mint',
		signed: false,
		mtg_foil: false,
		mtg_language: 'it',
		altered: false
	},
	user: {
		id: 7,
		username: 'seller',
		can_sell_via_hub: true,
		country_code: 'IT',
		user_type: 'pro'
	},
	...over
});

describe('createCardTraderClient', () => {
	it('sends the bearer token on every request', async () => {
		const { calls, fetchImpl } = fakeFetch((c) =>
			json(c.url.endsWith('/info') ? { id: 1, name: 'shop' } : [])
		);
		const ct = client(fetchImpl);
		await ct.info();
		await ct.expansions(1);
		expect(calls.map((c) => c.url)).toEqual([`${API}/info`, `${API}/expansions`]);
		for (const c of calls) expect(c.headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
	});

	it('spaces consecutive requests by minIntervalMs', async () => {
		const { calls, fetchImpl } = fakeFetch(() => json([]));
		const ct = client(fetchImpl, 30);
		await Promise.all([ct.expansions(1), ct.expansions(1), ct.expansions(1)]);
		for (let i = 1; i < calls.length; i++) {
			expect(calls[i].at - calls[i - 1].at).toBeGreaterThanOrEqual(25); // timers can fire a little early under load
		}
	});

	it('retries 429 and 5xx, not 401, and never leaks the token in errors', async () => {
		const { calls, fetchImpl } = fakeFetch((_, n) =>
			n === 1 ? json({ error: 'Too many requests' }, 429) : n === 2 ? json({}, 503) : json([])
		);
		await expect(client(fetchImpl).expansions(1)).resolves.toEqual([]);
		expect(calls).toHaveLength(3);

		const denied = fakeFetch(() => json({ error: 'unauthorized' }, 401));
		const err = await client(denied.fetchImpl)
			.info()
			.catch((e: Error) => e);
		expect(denied.calls).toHaveLength(1);
		expect(String(err)).toMatch(/401/);
		expect(String(err)).not.toContain(TOKEN);
	});

	it('finds the game id of Magic and filters the expansions by game', async () => {
		const { fetchImpl } = fakeFetch((c) =>
			json(
				c.url.endsWith('/games')
					? {
							array: [
								{ id: 5, name: 'Pokemon' },
								{ id: 1, name: 'Magic', display_name: 'MTG' }
							]
						}
					: [
							{ id: 100, game_id: 1, code: 'lea', name: 'Alpha' },
							{ id: 200, game_id: 5, code: 'base1', name: 'Base Set' }
						]
			)
		);
		const ct = client(fetchImpl);
		expect(await ct.magicGameId()).toBe(1);
		expect(await ct.expansions(1)).toEqual([{ id: 100, code: 'lea', name: 'Alpha' }]);
	});

	it('maps blueprints with their Scryfall and Cardmarket ids', async () => {
		const { calls, fetchImpl } = fakeFetch(() =>
			json([
				{
					id: 10,
					name: 'Lightning Bolt',
					version: null,
					game_id: 1,
					category_id: 1,
					expansion_id: 100,
					scryfall_id: 'ab4c5ef1-7f1a-4d3a-9c4e-1b2c3d4e5f60',
					card_market_ids: [123],
					tcg_player_id: 9
				},
				{ id: 11, name: 'Token', expansion_id: 100, game_id: 1 }
			])
		);
		const blueprints = await client(fetchImpl).blueprints(100);
		expect(calls[0].url).toBe(`${API}/blueprints/export?expansion_id=100`);
		expect(blueprints).toEqual([
			{
				id: 10,
				expansionId: 100,
				name: 'Lightning Bolt',
				version: null,
				scryfallId: 'ab4c5ef1-7f1a-4d3a-9c4e-1b2c3d4e5f60',
				cardMarketIds: [123]
			},
			{
				id: 11,
				expansionId: 100,
				name: 'Token',
				version: null,
				scryfallId: null,
				cardMarketIds: []
			}
		]);
	});

	it('keeps only valid Scryfall ids, dropping the suffix of variants like "-e"', async () => {
		const id = '282908d5-29e8-4a55-915e-64883ec3b714';
		const { fetchImpl } = fakeFetch(() =>
			json([
				{ id: 1, name: 'A', expansion_id: 9, scryfall_id: `${id}-e` },
				{ id: 2, name: 'B', expansion_id: 9, scryfall_id: id.toUpperCase() },
				{ id: 3, name: 'C', expansion_id: 9, scryfall_id: 'not-a-uuid' },
				{ id: 4, name: 'D', expansion_id: 9, scryfall_id: '' }
			])
		);
		const blueprints = await client(fetchImpl).blueprints(9);
		expect(blueprints.map((b) => b.scryfallId)).toEqual([id, id, null, null]);
	});

	it('maps marketplace products by blueprint, with properties and CardTrader Zero', async () => {
		const { calls, fetchImpl } = fakeFetch(() =>
			json({
				'10': [
					product(),
					product({
						id: 2,
						graded: true,
						on_vacation: true,
						price: { cents: 90, currency: 'EUR' },
						properties_hash: { condition: 'Played', mtg_foil: true, signed: true, altered: true },
						user: { id: 8, can_sell_via_hub: false }
					})
				]
			})
		);
		const products = await client(fetchImpl).products(100, { language: 'it', foil: false });
		expect(calls[0].url).toBe(
			`${API}/marketplace/products?expansion_id=100&language=it&foil=false`
		);
		expect(products.get(10)).toEqual([
			{
				blueprintId: 10,
				priceCents: 150,
				currency: 'EUR',
				quantity: 2,
				graded: false,
				onVacation: false,
				condition: 'Near Mint',
				language: 'it',
				foil: false,
				signed: false,
				altered: false,
				zero: true,
				seller: { id: 7, username: 'seller', country: 'IT', pro: true }
			},
			{
				blueprintId: 10,
				priceCents: 90,
				currency: 'EUR',
				quantity: 2,
				graded: true,
				onVacation: true,
				condition: 'Played',
				language: null,
				foil: true,
				signed: true,
				altered: true,
				zero: false,
				seller: null
			}
		]);
	});

	it('reads the shipping methods of a seller by username', async () => {
		const { calls, fetchImpl } = fakeFetch(() =>
			json([
				{
					id: 3,
					name: 'Lettera',
					tracked: false,
					min_estimate_shipping_days: 2,
					max_estimate_shipping_days: 5,
					max_cart_subtotal_price: { cents: 2500, currency: 'EUR' },
					shipping_method_costs: [
						{ from_grams: 14, to_grams: 20, price: { cents: 155, currency: 'EUR' } }
					]
				}
			])
		);
		const methods = await client(fetchImpl).shippingMethods('a b&c');
		expect(calls[0].url).toBe(`${API}/shipping_methods?username=a+b%26c`);
		expect(methods).toEqual([
			{
				id: 3,
				name: 'Lettera',
				tracked: false,
				days: [2, 5],
				freeQuantity: null,
				freePrice: null,
				maxSubtotal: 2500,
				costs: [{ from: 14, to: 20, price: 155 }]
			}
		]);
	});
});
