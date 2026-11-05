import { beforeAll, describe, expect, it } from 'vitest';
import { normalize } from '#lib/query/normalize';
import { LruCache } from '#lib/server/search/cache';
import { search, type ResultItem, type SearchResponse } from '#lib/server/search/search';
import { readFileSync } from 'node:fs';
import { buildIndex, type PrintingInput, type SearchIndex } from '#lib/server/index/build';
import type { OracleCardRow, PrintingRow } from '#lib/server/db/schema';
import { mapOracle, mapPrinting } from '#lib/server/scryfall/map';
import { buildMiniIndex, miniPrices } from './mini-index';

const readMini = (f: string) =>
	JSON.parse(readFileSync(`tests/fixtures/mini/${f}`, 'utf8')) as Record<string, unknown>[];

let idx: SearchIndex;
beforeAll(() => {
	idx = buildMiniIndex();
});

function ok(r: SearchResponse) {
	if (!r.ok) throw new Error(`parse error: ${r.error.message}`);
	return r;
}
const run = (q: string, page = 1) => ok(search(idx, q, { page }));
const names = (rows: ResultItem[]) => rows.map((r) => r.name);
const cardOf = (name: string) => idx.cards.find((c) => c.name === name)!;

describe('search', () => {
	it('t:creature c:r is sorted by name and reports tookMs', () => {
		const r = run('t:creature c:r');
		expect(r.total).toBeGreaterThan(0);
		expect(r.total).toBe(r.results.length);
		expect(names(r.results)).toEqual(
			[...names(r.results)].sort((a, b) => (normalize(a) < normalize(b) ? -1 : 1))
		);
		expect(r.results.map((x) => x.name)).toContain('Shivan Dragon');
		expect(typeof r.tookMs).toBe('number');
		expect(r.tookMs).toBeGreaterThanOrEqual(0);
		expect(r.tookMs).toBe(Math.round(r.tookMs * 100) / 100);
		expect(r.warnings).toEqual([]);
		expect(r.suggestions).toEqual([]);
		expect(r.hasMore).toBe(false);
		expect(r.page).toBe(1);
	});

	it('fills the result item from the displayed printing', () => {
		const [row] = run('!"Lightning Bolt"').results;
		const card = cardOf('Lightning Bolt');
		const p = card.printings[card.preferred];
		expect(row).toMatchObject({
			oracleId: card.oracleId,
			printingId: p.id,
			name: 'Lightning Bolt',
			displayName: 'Lightning Bolt',
			lang: 'en',
			manaCost: '{R}',
			typeLine: 'Instant',
			power: null,
			toughness: null,
			set: p.set,
			cn: p.cn,
			image: p.image,
			eur: p.eur,
			usd: p.usd,
			cm: p.cm,
			ct: p.ct,
			trend: null
		});
		const [fire] = run('!"Fire // Ice"').results;
		expect(fire.typeLine).toBe('Instant // Instant');
		const [goyf] = run('tarmogoyf').results;
		expect(goyf).toMatchObject({ power: '*', toughness: '1+*' });
	});

	it('carries the 30-day trend of the displayed printing', () => {
		const card = cardOf('Lightning Bolt');
		const p = card.printings[card.preferred];
		const trend = {
			direction: 'up' as const,
			change: 0.2,
			days: 30,
			source: 'cardmarket' as const
		};
		const withTrend = buildMiniIndex(
			new Map([[p.id, { eur: null, usd: null, cm: 1, priceTrend: trend }]])
		);
		const [row] = ok(search(withTrend, '!"Lightning Bolt"', { page: 1 })).results;
		expect(row).toMatchObject({ printingId: p.id, cm: 1, trend });
	});

	it('shows the Italian printing when the name matches in Italian', () => {
		const r = run('fulmine');
		const first = r.results[0];
		expect(first).toMatchObject({ name: 'Lightning Bolt', lang: 'it', displayName: 'Fulmine' });
		const card = cardOf('Lightning Bolt');
		const itPrinting = card.printings.find((p) => p.lang === 'it')!;
		expect(first.printingId).toBe(itPrinting.id);
	});

	it('shows the Japanese printing for a CJK query', () => {
		const [first] = run('稲妻').results;
		expect(first).toMatchObject({ name: 'Lightning Bolt', lang: 'ja', displayName: '稲妻' });
	});

	it('suggests close names when a name-only query finds nothing', () => {
		const r = run('lightnng bolt');
		expect(r.total).toBe(0);
		expect(r.suggestions).toContain('Lightning Bolt');
	});

	it('does not suggest for non-name queries, negations, CJK, or when there are results', () => {
		expect(run('lightnin bolt t:instant').suggestions).toEqual([]);
		expect(run('-lightnin').suggestions).toEqual([]);
		expect(run('lightnin or bolt').suggestions).toEqual([]);
		expect(run('稲稲稲').suggestions).toEqual([]);
		expect(run('bolt').suggestions).toEqual([]);
		expect(run('lightnng bolt').suggestions.length).toBeLessThanOrEqual(5);
	});

	it('returns ok:false for a syntax error', () => {
		const r = search(idx, '(t:elf', { page: 1 });
		expect(r.ok).toBe(false);
		if (!r.ok) expect(r.error.message).toEqual(expect.any(String));
	});

	it('an empty query has no results, warnings or suggestions', () => {
		const r = run('');
		expect(r).toMatchObject({
			total: 0,
			results: [],
			warnings: [],
			suggestions: [],
			hasMore: false
		});
		expect(run('   ').total).toBe(0);
	});

	it('passes the compiler warnings through', () => {
		const r = run('t:creature foo:bar');
		expect(r.warnings).toHaveLength(1);
		expect(r.total).toBeGreaterThan(0);
	});

	it('order:mv sorts every non-extra card by mana value, ties by name', () => {
		const r = run('order:mv');
		const nonExtra = idx.cards.filter((c) => !c.isExtra);
		expect(r.total).toBe(nonExtra.length);
		const cmcs = r.results.map((x) => cardOf(x.name).cmc);
		expect(cmcs).toEqual([...cmcs].sort((a, b) => a - b));
		const zeros = r.results.filter((x) => cardOf(x.name).cmc === 0).map((x) => x.name);
		expect(zeros).toEqual([...zeros].sort((a, b) => (normalize(a) < normalize(b) ? -1 : 1)));
		expect(r.results.every((x) => x.name !== 'Goblin')).toBe(true);
	});

	it('dir:desc reverses the primary order but keeps ties by name ascending', () => {
		const r = run('order:mv dir:desc');
		const cmcs = r.results.map((x) => cardOf(x.name).cmc);
		expect(cmcs).toEqual([...cmcs].sort((a, b) => b - a));
		const zeros = r.results.filter((x) => cardOf(x.name).cmc === 0).map((x) => x.name);
		expect(zeros).toEqual([...zeros].sort((a, b) => (normalize(a) < normalize(b) ? -1 : 1)));
	});

	it('-t:land has no lands; include:extras brings the tokens back', () => {
		const r = run('-t:land');
		expect(r.total).toBeGreaterThan(0);
		for (const row of r.results) expect(cardOf(row.name).typeNorm).not.toContain('land');
		expect(names(run('include:extras t:token').results)).toContain('Goblin');
		expect(names(run('t:token').results)).not.toContain('Goblin');
	});

	it('order:cm and order:ct sort by the shown printing, without a price last', () => {
		const priced = buildMiniIndex(miniPrices());
		for (const key of ['cm', 'ct'] as const) {
			for (const dir of ['asc', 'desc']) {
				const r = ok(search(priced, `order:${key} dir:${dir}`, { page: 1 }));
				const shown = r.results.map((x) => {
					const card = priced.cards.find((c) => c.oracleId === x.oracleId)!;
					return card.printings.find((p) => p.id === x.printingId)![key];
				});
				const firstNull = shown.indexOf(null);
				expect(firstNull).toBeGreaterThan(0);
				expect(shown.slice(firstNull).every((v) => v === null)).toBe(true);
				const values = shown.slice(0, firstNull) as number[];
				expect(values).toEqual([...values].sort((a, b) => (dir === 'asc' ? a - b : b - a)));
			}
		}
	});

	it('order:edhrec, power, toughness and eur put nulls last whatever the direction', () => {
		for (const dir of ['asc', 'desc']) {
			const edhrec = run(`order:edhrec dir:${dir}`).results.map((x) => cardOf(x.name).edhrecRank);
			const firstNull = edhrec.indexOf(null);
			expect(firstNull).toBeGreaterThan(0);
			expect(edhrec.slice(firstNull).every((v) => v === null)).toBe(true);
			const ranks = edhrec.slice(0, firstNull) as number[];
			expect(ranks).toEqual([...ranks].sort((a, b) => (dir === 'asc' ? a - b : b - a)));

			const power = run(`t:creature order:power dir:${dir}`).results.map(
				(x) => cardOf(x.name).power
			);
			const pNull = power.indexOf(null);
			if (pNull >= 0) expect(power.slice(pNull).every((v) => v === null)).toBe(true);
			const nums = power.filter((v) => v !== null) as number[];
			expect(nums).toEqual([...nums].sort((a, b) => (dir === 'asc' ? a - b : b - a)));

			const tough = run(`t:creature order:toughness dir:${dir}`).results.map(
				(x) => cardOf(x.name).toughness
			);
			const tNull = tough.indexOf(null);
			if (tNull >= 0) expect(tough.slice(tNull).every((v) => v === null)).toBe(true);
		}
	});

	it('order:eur / order:usd use the displayed printing price, nulls last', () => {
		const priced = buildMiniIndex();
		const [a, b, c] = priced.cards.filter((x) => !x.isExtra);
		a.printings[a.preferred].usd = 5;
		b.printings[b.preferred].usd = 1;
		c.printings[c.preferred].usd = 9;
		for (const dir of ['asc', 'desc'] as const) {
			const r = ok(search(priced, `order:usd dir:${dir}`, { page: 1 }));
			const usd = r.results.map((x) => x.usd);
			expect(usd.slice(3).every((v) => v === null)).toBe(true);
			expect(usd.slice(0, 3)).toEqual(dir === 'asc' ? [1, 5, 9] : [9, 5, 1]);
		}
	});

	it('order:released and order:rarity use the displayed printing', () => {
		const released = run('order:released').results.map((x) => {
			const card = cardOf(x.name);
			return card.printings.find((p) => p.id === x.printingId)!.released;
		});
		expect(released).toEqual([...released].sort());
		const ranks = run('order:rarity dir:desc').results.map((x) => {
			const card = cardOf(x.name);
			return card.printings.find((p) => p.id === x.printingId)!.rarityRank;
		});
		expect(ranks).toEqual([...ranks].sort((p, q) => q - p));
	});

	it('order:color sorts by colour mask, then name; order:set by release date then collector number', () => {
		const masks = run('order:color').results.map((x) => cardOf(x.name).colorMask);
		expect(masks).toEqual([...masks].sort((p, q) => p - q));
		const rows = run('order:set unique:prints s:sld').results.map((x) => {
			const card = cardOf(x.name);
			return card.printings.find((p) => p.id === x.printingId)!;
		});
		const key = (p: (typeof rows)[number]) => [p.released, p.cn] as const;
		const sorted = [...rows].sort((p, q) => {
			const [pr, pc] = key(p);
			const [qr, qc] = key(q);
			return pr < qr ? -1 : pr > qr ? 1 : pc.localeCompare(qc, 'en', { numeric: true });
		});
		expect(rows.map((p) => p.id)).toEqual(sorted.map((p) => p.id));
	});

	it('page beyond the end gives no results and hasMore false', () => {
		const r = run('', 9999);
		expect(r).toMatchObject({ results: [], hasMore: false, page: 9999 });
		const beyond = run('t:land', 9999);
		expect(beyond.results).toEqual([]);
		expect(beyond.hasMore).toBe(false);
		expect(beyond.total).toBeGreaterThan(0);
	});

	it('paginates by 60', () => {
		const r1 = run('unique:prints');
		expect(r1.total).toBeGreaterThan(60);
		expect(r1.results).toHaveLength(60);
		expect(r1.hasMore).toBe(true);
		const lastPage = Math.ceil(r1.total / 60);
		const rl = run('unique:prints', lastPage);
		expect(rl.results).toHaveLength(r1.total - 60 * (lastPage - 1));
		expect(rl.hasMore).toBe(false);
		const r2 = run('unique:prints', 2);
		expect(r2.results[0].printingId).not.toBe(r1.results[0].printingId);
	});

	it('unique:prints gives one row per printing matching the set', () => {
		const set = 'clb';
		const expected = idx.cards.flatMap((c) =>
			c.printings.filter((p) => p.set === set).map((p) => p.id)
		);
		expect(expected.length).toBeGreaterThan(0);
		const r = run(`s:${set} unique:prints`);
		expect(r.total).toBe(expected.length);
		expect(r.results.map((x) => x.printingId).sort()).toEqual([...expected].sort());
		for (const row of r.results) expect(row.set).toBe(set);
		const cards = run(`s:${set}`);
		expect(cards.total).toBeLessThanOrEqual(r.total);
	});

	it('unique:cards needs one printing to satisfy every printing-level term (Scryfall)', () => {
		// a card with a printing in set S, and rarity R only on printings outside S
		const pick = idx.cards
			.flatMap((card) =>
				card.printings.map((p) => {
					const inSet = card.printings.filter((q) => q.set === p.set);
					const other = card.printings.find(
						(q) => q.set !== p.set && inSet.every((s) => s.rarityRank !== q.rarityRank)
					);
					return other && { card, set: p.set, rank: other.rarityRank };
				})
			)
			.find((x) => x !== undefined);
		expect(pick).toBeDefined();
		const { card, set, rank } = pick!;
		const rarity = ['common', 'uncommon', 'rare', 'mythic', 'special', 'bonus'][rank];
		const name = `!"${card.name}"`;
		expect(run(`${name} s:${set} r:${rarity}`).total).toBe(0);
		const negated = run(`${name} s:${set} -r:${rarity}`);
		expect(negated.total).toBe(1);
		// the row shows a printing that satisfies the query
		expect(negated.results[0].set).toBe(set);
	});

	it('ignores memorabilia and playtest printings unless extras are shown (Scryfall)', () => {
		const oracles = readMini('oracle_cards.json').map(
			(c) => mapOracle(c as never) as OracleCardRow
		);
		const rows: PrintingInput[] = readMini('all_cards.json').map(
			(c) => mapPrinting(c as never) as PrintingRow
		);
		const bolt = oracles.find((o) => o.name === 'Lightning Bolt')!;
		const gold = rows.find((p) => p.oracleId === bolt.oracleId)!;
		Object.assign(gold, { setType: 'memorabilia', releasedAt: '1990-01-01', setCode: 'zzz' });
		const index = buildIndex(oracles, rows, new Map());
		const total = (q: string) => ok(search(index, q, { page: 1 })).total;
		expect(total('!"Lightning Bolt" year=1990')).toBe(0);
		expect(total('!"Lightning Bolt" year=1990 include:extras')).toBe(1);
		expect(total('!"Lightning Bolt" s:zzz')).toBe(1); // a set term shows them
		const prints = rows.filter((p) => p.oracleId === bolt.oracleId).length;
		expect(total('!"Lightning Bolt" unique:prints')).toBe(prints - 1);
		expect(total('!"Lightning Bolt"')).toBe(1);
	});

	it('pages of a large result set are the slices of one total order (partial selection)', () => {
		const q = 'unique:prints order:usd dir:desc';
		const first = run(q);
		const pages = Math.ceil(first.total / 60);
		expect(pages).toBeGreaterThan(3);
		const all = Array.from({ length: pages }, (_, i) => run(q, i + 1).results).flat();
		expect(all).toHaveLength(first.total);
		expect(new Set(all.map((r) => r.printingId)).size).toBe(first.total);
		const usd = all.map((r) => r.usd);
		const firstNull = usd.indexOf(null);
		const priced = usd.slice(0, firstNull === -1 ? usd.length : firstNull) as number[];
		expect(priced).toEqual([...priced].sort((a, b) => b - a));
		if (firstNull >= 0) expect(usd.slice(firstNull).every((v) => v === null)).toBe(true);
		// same order on every run, ties included
		expect(run(q, 2).results.map((r) => r.printingId)).toEqual(
			all.slice(60, 120).map((r) => r.printingId)
		);
	});

	it('serves an identical query from the cache (same response object)', () => {
		const a = search(idx, 't:creature c:r', { page: 1 });
		const b = search(idx, '  t:creature c:r  ', { page: 1 });
		expect(b).toBe(a);
		if (a.ok && b.ok) expect(b.results).toBe(a.results);
		const other = search(idx, 't:creature c:r', { page: 2 });
		expect(other).not.toBe(a);
	});

	it('cache: false runs the query again and leaves the cache alone (benchmarks)', () => {
		const cached = search(idx, 't:goblin', { page: 1 });
		const fresh = search(idx, 't:goblin', { page: 1, cache: false });
		expect(fresh).not.toBe(cached);
		expect(fresh).toEqual({ ...cached, tookMs: expect.any(Number) });
		expect(search(idx, 't:goblin', { page: 1 })).toBe(cached);
		const uncachedOnly = search(idx, 't:elf', { page: 1, cache: false });
		expect(search(idx, 't:elf', { page: 1 })).not.toBe(uncachedOnly);
	});

	it('caches parse errors and drops the cache when the index object changes', () => {
		const e1 = search(idx, '(t:elf', { page: 1 });
		expect(search(idx, '(t:elf', { page: 1 })).toBe(e1);
		const first = search(idx, 'bolt', { page: 1 });
		const other = buildMiniIndex();
		const second = search(other, 'bolt', { page: 1 });
		expect(second).not.toBe(first);
		expect(search(other, 'bolt', { page: 1 })).toBe(second);
		// back on the first index: its entries were dropped when the index changed
		expect(search(idx, 'bolt', { page: 1 })).not.toBe(first);
	});
});

describe('LruCache', () => {
	it('evicts the least recently used entry beyond its capacity', () => {
		const cache = new LruCache<number>(2);
		cache.set('a', 1);
		cache.set('b', 2);
		expect(cache.get('a')).toBe(1); // a is now the most recent
		cache.set('c', 3);
		expect(cache.get('b')).toBeUndefined();
		expect(cache.get('a')).toBe(1);
		expect(cache.get('c')).toBe(3);
		cache.clear();
		expect(cache.size).toBe(0);
	});
});
