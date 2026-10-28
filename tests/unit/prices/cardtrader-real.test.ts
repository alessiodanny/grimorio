/**
 * Contract test on real CardTrader responses (recorded 2026-10-27, Core Set 2019, sellers anonymised):
 * the client and the minimum computation must read them as the made-up fixtures assume.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createCardTraderClient } from '../../../src/lib/server/prices/cardtrader-client.ts';
import { minimaOf, toScryfallLang } from '../../../src/lib/server/prices/cardtrader.ts';

const DIR = new URL('../../fixtures/prices/cardtrader/', import.meta.url);
const read = (file: string) => readFileSync(new URL(file, DIR), 'utf8');

const routes: Record<string, string> = {
	'/games': 'games.json',
	'/expansions': 'expansions.json',
	'/blueprints/export?expansion_id=12': 'blueprints-m19.json',
	'/marketplace/products?expansion_id=12&language=it&foil=false': 'products-m19-it-false.json',
	'/marketplace/products?expansion_id=12&language=en&foil=true': 'products-m19-en-true.json'
};

const fetchImpl = (async (input: RequestInfo | URL) => {
	const path = String(input).replace('https://api.cardtrader.com/api/v2', '');
	const file = routes[path];
	return file ? new Response(read(file)) : new Response('{}', { status: 404 });
}) as typeof fetch;

const client = createCardTraderClient({ token: 't', fetchImpl, minIntervalMs: 0 });

describe('real CardTrader responses', () => {
	it('finds Magic and Core Set 2019 among the expansions of every game', async () => {
		const gameId = await client.magicGameId();
		expect(gameId).toBe(1);
		const expansions = await client.expansions(gameId);
		expect(expansions).toContainEqual({ id: 12, code: 'm19', name: 'Core Set 2019' });
		expect(expansions.every((e) => e.id !== 0)).toBe(true);
	});

	it('reads blueprints with their Scryfall and Cardmarket ids', async () => {
		const blueprints = await client.blueprints(12);
		const elves = blueprints.find((b) => b.id === 515)!;
		expect(elves).toMatchObject({
			expansionId: 12,
			name: 'Llanowar Elves',
			version: null,
			cardMarketIds: [359654]
		});
		expect(elves.scryfallId).toMatch(/^[0-9a-f-]{36}$/);
	});

	it('reads offers in euro with the documented properties, and computes the minima', async () => {
		const raw = JSON.parse(read('products-m19-it-false.json'))['515'] as {
			price: { cents: number };
			properties_hash: { condition: string; signed: boolean; altered: boolean };
			graded: boolean;
			on_vacation: boolean;
			user: { can_sell_via_hub: boolean };
		}[];
		const products = (await client.products(12, { language: 'it', foil: false })).get(515)!;
		expect(products).toHaveLength(raw.length);
		for (const p of products) {
			expect(p).toMatchObject({ currency: 'EUR', language: 'it', foil: false });
			expect([
				'Mint',
				'Near Mint',
				'Slightly Played',
				'Moderately Played',
				'Played',
				'Poor'
			]).toContain(p.condition);
		}
		expect(toScryfallLang(products[0].language!)).toBe('it');

		const admitted = raw.filter(
			(p) =>
				['Mint', 'Near Mint'].includes(p.properties_hash.condition) &&
				!p.properties_hash.signed &&
				!p.properties_hash.altered &&
				!p.graded &&
				!p.on_vacation
		);
		const zero = admitted.filter((p) => p.user.can_sell_via_hub);
		expect(minimaOf(products, { language: 'it', foil: false })).toEqual({
			min: admitted.length ? Math.min(...admitted.map((p) => p.price.cents)) : null,
			minZero: zero.length ? Math.min(...zero.map((p) => p.price.cents)) : null,
			count: admitted.length
		});
	});

	it('reads foil offers as foil', async () => {
		const byBlueprint = await client.products(12, { language: 'en', foil: true });
		const all = [...byBlueprint.values()].flat();
		expect(all.length).toBeGreaterThan(0);
		expect(all.every((p) => p.foil && p.language === 'en')).toBe(true);
	});
});
