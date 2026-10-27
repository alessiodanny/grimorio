/**
 * Search latency benchmark (spec §6.6, §10): p95 < 20 ms on a 32,000-card index shaped like the
 * real one. bench-2000.json is replicated 16 times (unique oracle ids, names suffixed " #k"); each
 * card gets 14 printings like the real data (39k cards, 547k printings): its English printing,
 * 7 English reprints in other sets and years, and 6 printings in other languages whose printed
 * name, type and text come from the localized printings of the mini fixture (≈ 6 localized
 * entries per card, as in the real index). 50 queries × 20 runs, cache disabled.
 *
 *   pnpm test:bench
 */
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { OracleCardRow, PrintingRow } from '../../src/lib/server/db/schema.ts';
import { buildIndex, type PriceMap, type SearchIndex } from '../../src/lib/server/index/build.ts';
import { mapOracle, mapPrinting, mapPriceSnapshot } from '../../src/lib/server/scryfall/map.ts';
import { BENCH_QUERIES, formatLatency, measureSearch, P95_LIMIT_MS } from './measure.ts';

const COPIES = 16;
const REPRINTS = 7;
const LOCALIZED = 6;
const REPRINT_SETS = [
	'lea',
	'leb',
	'2ed',
	'3ed',
	'4ed',
	'5ed',
	'ice',
	'mir',
	'tmp',
	'usg',
	'mmq',
	'inv',
	'ody',
	'ons',
	'mrd',
	'chk',
	'rav',
	'tsp',
	'lrw',
	'ala',
	'zen',
	'som',
	'isd',
	'rtr',
	'ths',
	'ktk',
	'bfz',
	'soi',
	'kld',
	'akh',
	'xln',
	'dom',
	'm19',
	'grn',
	'rna',
	'war',
	'eld',
	'thb',
	'iko',
	'znr',
	'khm',
	'stx',
	'afr',
	'mid',
	'vow',
	'neo',
	'snc',
	'dmu',
	'bro',
	'one',
	'mom',
	'woe',
	'lci',
	'mkm',
	'otj',
	'blb',
	'dsk',
	'fdn',
	'dft',
	'tdm'
];
const RARITIES = ['common', 'uncommon', 'rare', 'mythic'];

type Json = Record<string, unknown>;
const readJson = (path: string) =>
	JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as Json[];

/** Localized printed fields from the mini fixture, grouped by language. */
function localizedPool(): Map<string, Partial<PrintingRow>[]> {
	const pool = new Map<string, Partial<PrintingRow>[]>();
	for (const json of readJson('../fixtures/mini/all_cards.json')) {
		const row = mapPrinting(json);
		if (row.lang === 'en' || !row.printedName) continue;
		const fields = {
			lang: row.lang,
			printedName: row.printedName,
			printedTypeLine: row.printedTypeLine,
			printedText: row.printedText
		};
		pool.set(row.lang, [...(pool.get(row.lang) ?? []), fields]);
	}
	return pool;
}

function buildBenchIndex(): SearchIndex {
	const cards = readJson('../fixtures/bench-2000.json');
	const pool = localizedPool();
	const langs = [...pool.keys()];
	const oracles: OracleCardRow[] = [];
	const printings: PrintingRow[] = [];
	const prices: PriceMap = new Map();
	let serial = 0;
	for (let k = 0; k < COPIES; k++) {
		cards.forEach((card, c) => {
			const oracleId = `${card.oracle_id}-${k}`;
			const faces = (card.card_faces as Json[] | undefined)?.map((f) => ({
				...f,
				name: `${f.name} #${k}`
			}));
			oracles.push({
				...(mapOracle(card) as OracleCardRow),
				oracleId,
				name: `${card.name} #${k}`,
				cardFaces: faces ?? null
			});
			const base = { ...(mapPrinting(card) as PrintingRow), oracleId };
			const price = mapPriceSnapshot(card, '2026-10-26');
			const add = (over: Partial<PrintingRow>, factor: number) => {
				const id = `p-${++serial}`;
				printings.push({ ...base, ...over, id });
				if (price && factor > 0)
					prices.set(id, {
						eur: price.eur == null ? null : price.eur * factor,
						usd: price.usd == null ? null : price.usd * factor
					});
			};
			add({}, 1);
			for (let r = 0; r < REPRINTS; r++) {
				const n = c * 7 + k * 3 + r;
				add(
					{
						setCode: REPRINT_SETS[n % REPRINT_SETS.length],
						collectorNumber: String(n % 300),
						rarity: RARITIES[n % RARITIES.length],
						releasedAt: `${1994 + (n % 32)}-0${1 + (n % 9)}-15`
					},
					0.5 + (n % 5) / 2
				);
			}
			for (let l = 0; l < LOCALIZED; l++) {
				const lang = langs[(c + k + l) % langs.length];
				const entries = pool.get(lang)!;
				add({ ...entries[(c * 13 + k) % entries.length], promo: false }, 0);
			}
		});
	}
	return buildIndex(oracles, printings, prices);
}

describe('search benchmark', () => {
	let index: SearchIndex;
	beforeAll(() => {
		index = buildBenchIndex();
	});

	it(`p95 is under ${P95_LIMIT_MS} ms on a ${COPIES * 2000}-card index shaped like the real one`, () => {
		expect(index.cards).toHaveLength(COPIES * 2000);
		const printingCount = index.cards.reduce((n, card) => n + card.printings.length, 0);
		const localizedCount = index.cards.reduce((n, card) => n + card.localized.length, 0);
		expect(printingCount / index.cards.length).toBe(1 + REPRINTS + LOCALIZED);
		expect(localizedCount / index.cards.length).toBeGreaterThanOrEqual(5);
		expect(BENCH_QUERIES).toHaveLength(50);

		const latency = measureSearch(index);
		console.log(formatLatency('bench', latency));
		expect(latency.failed).toEqual([]);
		expect(latency.p95).toBeLessThan(P95_LIMIT_MS);
	});
});
