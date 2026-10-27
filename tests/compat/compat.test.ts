/**
 * Scryfall compatibility (spec §10): our `unique:cards` results must equal the oracle ids that
 * Scryfall returned (tests/compat/fixtures, written by `pnpm compat:refresh`) for ≥ 95% of the
 * queries in tests/compat/queries.txt. Needs a fully imported database:
 *
 *   COMPAT_DATABASE_URL=postgres://… pnpm test:compat
 */
import { existsSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { createDb } from '../../src/lib/server/db/client.ts';
import { loadIndex, type SearchIndex } from '../../src/lib/server/index/build.ts';
import { search } from '../../src/lib/server/search/search.ts';
import { formatLatency, measureSearch, P95_LIMIT_MS } from '../bench/measure.ts';

const THRESHOLD = 0.95;
const MAX_LISTED = 8;
const COMPAT = new URL('./', import.meta.url);
const databaseUrl = process.env.COMPAT_DATABASE_URL;

interface CompatFixture {
	query: string;
	oracleIds: string[];
}

const queries = readFileSync(new URL('queries.txt', COMPAT), 'utf8')
	.split('\n')
	.map((line) => line.trim())
	.filter((line) => line !== '' && !line.startsWith('#'));

const fixtureUrl = (n: number) => new URL(`fixtures/${n}.json`, COMPAT);
const readFixture = (n: number): CompatFixture =>
	JSON.parse(readFileSync(fixtureUrl(n), 'utf8')) as CompatFixture;

/** Every oracle id our search returns for `q` (all pages), or the error that stopped it. */
function ourOracleIds(index: SearchIndex, q: string): { ids: Set<string>; notes: string[] } {
	const ids = new Set<string>();
	const notes: string[] = [];
	for (let page = 1; ; page++) {
		const res = search(index, q, { page });
		if (!res.ok) return { ids, notes: [`parse error: ${res.error.message}`] };
		if (page === 1) notes.push(...res.warnings.map((w) => `warning: ${w.message}`));
		for (const item of res.results) ids.add(item.oracleId);
		if (!res.hasMore) return { ids, notes };
	}
}

describe('compat fixtures', () => {
	it('has one fixture per query in queries.txt, for the same query text', () => {
		expect(queries).toHaveLength(100);
		queries.forEach((query, i) => {
			expect(existsSync(fixtureUrl(i + 1)), `fixture ${i + 1}.json`).toBe(true);
			expect(readFixture(i + 1).query).toBe(query);
		});
		expect(existsSync(fixtureUrl(queries.length + 1))).toBe(false);
	});
});

describe.skipIf(!databaseUrl)('Scryfall compatibility', () => {
	let index: SearchIndex;

	beforeAll(async () => {
		const { db, sql } = createDb(databaseUrl!);
		try {
			index = await loadIndex(db);
		} finally {
			await sql.end();
		}
	});

	it(`returns the same cards as Scryfall for at least ${THRESHOLD * 100}% of the queries`, () => {
		const name = (id: string) => index.byOracleId.get(id)?.name ?? id;
		const list = (ids: string[]) =>
			ids.slice(0, MAX_LISTED).map(name).join(' | ') +
			(ids.length > MAX_LISTED ? ` | … (+${ids.length - MAX_LISTED})` : '');

		const report: string[] = [];
		let matched = 0;
		queries.forEach((query, i) => {
			const expected = new Set(readFixture(i + 1).oracleIds);
			const { ids, notes } = ourOracleIds(index, query);
			const missing = [...expected].filter((id) => !ids.has(id));
			const extra = [...ids].filter((id) => !expected.has(id));
			if (missing.length === 0 && extra.length === 0) {
				matched++;
				return;
			}
			report.push(
				`#${i + 1} ${query}  (scryfall ${expected.size}, grimorio ${ids.size})`,
				...notes.map((n) => `    ${n}`),
				...(missing.length ? [`    missing ${missing.length}: ${list(missing)}`] : []),
				...(extra.length ? [`    extra ${extra.length}: ${list(extra)}`] : [])
			);
		});

		console.log(
			[`compat: ${matched}/${queries.length} queries match Scryfall`, ...report].join('\n')
		);
		expect(matched / queries.length).toBeGreaterThanOrEqual(THRESHOLD);
	});

	it(`searches the real index with p95 under ${P95_LIMIT_MS} ms (spec §6.6)`, () => {
		const latency = measureSearch(index);
		console.log(formatLatency('real index', latency));
		expect(latency.failed).toEqual([]);
		expect(latency.p95).toBeLessThan(P95_LIMIT_MS);
	});
});
