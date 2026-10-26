/**
 * Search latency benchmark (spec §6.6, §10): p95 < 20 ms on a 32,000-card index.
 * The index is bench-2000.json replicated 16 times (unique oracle ids, names suffixed " #k");
 * 50 representative queries × 20 runs, cache disabled.
 *
 *   pnpm test:bench
 */
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { OracleCardRow, PrintingRow } from '../../src/lib/server/db/schema.ts';
import { buildIndex, type PriceMap, type SearchIndex } from '../../src/lib/server/index/build.ts';
import { mapOracle, mapPrinting, mapPriceSnapshot } from '../../src/lib/server/scryfall/map.ts';
import { search } from '../../src/lib/server/search/search.ts';

const COPIES = 16;
const RUNS = 20;
const P95_LIMIT_MS = 20;

const QUERIES = [
	'lightning',
	'dragon',
	'elf warrior',
	'!"Lightning Bolt"',
	'fulmine',
	't:creature',
	't:creature c:r',
	't:"legendary creature" c:g',
	't:instant o:"draw a card"',
	'o:flying t:creature c:w mv<=3',
	'o:"enters the battlefield"',
	'o:/^when .* dies/',
	'o:/\\bdestroy target (creature|artifact)\\b/',
	'o:"~ deals"',
	'c:rg',
	'c=wu t:creature',
	'c<=b mv<=2',
	'c:m t:legendary',
	'c:c t:artifact',
	'id:esper',
	'id<=simic t:creature',
	'mv>=5 t:creature',
	'mv=3',
	'mv:even t:sorcery',
	'm:rr',
	'm:{W/U}',
	'm={2}{G}',
	'pow>=4 tou<=3',
	'pow=0',
	'loy>=4',
	'r:mythic',
	'r>=rare t:creature',
	's:m19',
	'f:modern t:creature c:b',
	'f:pauper',
	'banned:legacy',
	'k:flying c:u',
	'a:"john avon"',
	'year>=2020 t:land',
	'lang:ja',
	'eur<1 t:creature',
	'usd>=10',
	'is:commander',
	'is:dfc',
	'is:vanilla',
	'(t:elf or t:goblin) c:g',
	'-t:creature c:g o:search',
	't:creature -(c:r or c:b) mv<=2',
	'order:edhrec t:creature c:g',
	'order:usd dir:desc unique:prints t:creature'
];

/** bench-2000.json × 16: copy k gets unique ids and " #k" appended to every name. */
function buildBenchIndex(): SearchIndex {
	const cards = JSON.parse(
		readFileSync(new URL('../fixtures/bench-2000.json', import.meta.url), 'utf8')
	) as Array<Record<string, unknown>>;
	const oracles: OracleCardRow[] = [];
	const printings: PrintingRow[] = [];
	const prices: PriceMap = new Map();
	for (let k = 0; k < COPIES; k++) {
		for (const card of cards) {
			const copy = structuredClone(card);
			copy.id = `${card.id}-${k}`;
			copy.oracle_id = `${card.oracle_id}-${k}`;
			copy.name = `${card.name} #${k}`;
			const faces = copy.card_faces as Array<Record<string, unknown>> | undefined;
			for (const face of faces ?? []) face.name = `${face.name} #${k}`;
			oracles.push(mapOracle(copy) as OracleCardRow);
			printings.push(mapPrinting(copy) as PrintingRow);
			const price = mapPriceSnapshot(copy, '2026-10-26');
			if (price) prices.set(copy.id, { eur: price.eur ?? null, usd: price.usd ?? null });
		}
	}
	return buildIndex(oracles, printings, prices);
}

const percentile = (sorted: number[], p: number) =>
	sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];

describe('search benchmark', () => {
	let index: SearchIndex;
	beforeAll(() => {
		index = buildBenchIndex();
	});

	it(`p95 is under ${P95_LIMIT_MS} ms on a ${COPIES * 2000}-card index`, () => {
		expect(index.cards).toHaveLength(COPIES * 2000);
		expect(QUERIES).toHaveLength(50);

		// warm-up: JIT and lazily built structures are not part of the measure
		for (const q of QUERIES) search(index, q, { page: 1, cache: false });

		const times: number[] = [];
		const worst = new Map<string, number>();
		for (let run = 0; run < RUNS; run++) {
			for (const q of QUERIES) {
				const start = performance.now();
				const res = search(index, q, { page: 1, cache: false });
				const ms = performance.now() - start;
				expect(res.ok).toBe(true);
				times.push(ms);
				worst.set(q, Math.max(worst.get(q) ?? 0, ms));
			}
		}
		times.sort((a, b) => a - b);
		const p50 = percentile(times, 50);
		const p95 = percentile(times, 95);
		const slowest = [...worst]
			.sort((a, b) => b[1] - a[1])
			.slice(0, 5)
			.map(([q, ms]) => `${ms.toFixed(1)} ms  ${q}`);
		console.log(
			[
				`bench: ${times.length} searches, p50 ${p50.toFixed(2)} ms, p95 ${p95.toFixed(2)} ms, max ${times[times.length - 1].toFixed(2)} ms`,
				'slowest queries (worst run):',
				...slowest.map((s) => `  ${s}`)
			].join('\n')
		);
		expect(p95).toBeLessThan(P95_LIMIT_MS);
	});
});
