/**
 * The latency measure shared by the synthetic benchmark and the real-index check in the compat
 * suite (spec §6.6: p95 < 20 ms per server-side search, cache disabled).
 *
 * The 20 ms target is measured on production-class hardware (see docs/deploy.md, "Verifica
 * prestazioni"). Shared CI runners are slower and noisy, so the workflows raise the ceiling with
 * GRIMORIO_P95_LIMIT_MS; the measured p50/p95/max are always printed.
 */
import { search } from '../../src/lib/server/search/search.ts';
import type { SearchIndex } from '../../src/lib/server/index/build.ts';

export const P95_TARGET_MS = 20;

function limitFromEnv(raw: string | undefined): number {
	if (raw === undefined || raw.trim() === '') return P95_TARGET_MS;
	const limit = Number(raw);
	if (!Number.isFinite(limit) || limit <= 0) {
		throw new Error(`GRIMORIO_P95_LIMIT_MS must be a positive number of ms, got "${raw}"`);
	}
	return limit;
}

/** The p95 ceiling the tests assert: GRIMORIO_P95_LIMIT_MS, or the spec target. */
export const P95_LIMIT_MS = limitFromEnv(process.env.GRIMORIO_P95_LIMIT_MS);
export const RUNS = 20;

/** 50 representative queries: names, every operator family, regexes, sorts, unique:prints. */
export const BENCH_QUERIES = [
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

export interface Latency {
	count: number;
	p50: number;
	p95: number;
	max: number;
	/** The slowest queries by median time, formatted for the log. */
	slowest: string[];
	failed: string[];
}

const percentile = (sorted: number[], p: number) =>
	sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];

/** Runs every query `RUNS` times (after one warm-up pass) with the cache off. */
export function measureSearch(index: SearchIndex, queries = BENCH_QUERIES): Latency {
	const failed = queries.filter((q) => !search(index, q, { page: 1, cache: false }).ok);
	const times: number[] = [];
	const perQuery = new Map<string, number[]>();
	for (let run = 0; run < RUNS; run++) {
		for (const q of queries) {
			const start = performance.now();
			search(index, q, { page: 1, cache: false });
			const ms = performance.now() - start;
			times.push(ms);
			perQuery.set(q, [...(perQuery.get(q) ?? []), ms]);
		}
	}
	times.sort((a, b) => a - b);
	const slowest = [...perQuery]
		.map(
			([q, ms]) =>
				[
					q,
					percentile(
						[...ms].sort((a, b) => a - b),
						50
					)
				] as const
		)
		.sort((a, b) => b[1] - a[1])
		.slice(0, 8)
		.map(([q, ms]) => `  ${ms.toFixed(1)} ms  ${q}`);
	return {
		count: times.length,
		p50: percentile(times, 50),
		p95: percentile(times, 95),
		max: times[times.length - 1],
		slowest,
		failed
	};
}

export const formatLatency = (label: string, l: Latency) =>
	[
		`${label}: ${l.count} searches, p50 ${l.p50.toFixed(2)} ms, p95 ${l.p95.toFixed(2)} ms, max ${l.max.toFixed(2)} ms`,
		`p95 ceiling ${P95_LIMIT_MS} ms (spec target ${P95_TARGET_MS} ms on production hardware)`,
		'slowest queries (median):',
		...l.slowest
	].join('\n');
