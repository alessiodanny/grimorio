import { readFileSync } from 'node:fs';
import { buildIndex, type PriceMap, type SearchIndex } from '#lib/server/index/build';
import type { OracleCardRow, PrintingRow } from '#lib/server/db/schema';
import { mapOracle, mapPrinting } from '#lib/server/scryfall/map';

type Json = Record<string, unknown>;
const read = (f: string) => JSON.parse(readFileSync(`tests/fixtures/mini/${f}`, 'utf8')) as Json[];

/** The 50-card mini fixture as an in-memory index (cards in oracle_cards.json order, no prices). */
export function buildMiniIndex(prices: PriceMap = new Map()): SearchIndex {
	const oracles = read('oracle_cards.json').map((c) => mapOracle(c as never) as OracleCardRow);
	const printings = read('all_cards.json').map((c) => mapPrinting(c as never) as PrintingRow);
	return buildIndex(oracles, printings, prices);
}

/** Made-up cm/ct for every third printing (the others have none), from the printing id. */
export function miniPrices(): PriceMap {
	const prices: PriceMap = new Map();
	for (const [i, c] of read('all_cards.json').entries()) {
		if (i % 3 === 0) continue;
		prices.set(String(c.id), { eur: null, usd: null, cm: (i % 17) / 4, ct: (i % 13) / 2 });
	}
	return prices;
}
