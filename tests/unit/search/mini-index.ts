import { readFileSync } from 'node:fs';
import { buildIndex, type SearchIndex } from '#lib/server/index/build';
import type { OracleCardRow, PrintingRow } from '#lib/server/db/schema';
import { mapOracle, mapPrinting } from '#lib/server/scryfall/map';

type Json = Record<string, unknown>;
const read = (f: string) => JSON.parse(readFileSync(`tests/fixtures/mini/${f}`, 'utf8')) as Json[];

/** The 50-card mini fixture as an in-memory index (cards in oracle_cards.json order, no prices). */
export function buildMiniIndex(): SearchIndex {
	const oracles = read('oracle_cards.json').map((c) => mapOracle(c as never) as OracleCardRow);
	const printings = read('all_cards.json').map((c) => mapPrinting(c as never) as PrintingRow);
	return buildIndex(oracles, printings, new Map());
}
