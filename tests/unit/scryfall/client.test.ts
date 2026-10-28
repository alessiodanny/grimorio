import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createScryfallSource } from '#lib/server/scryfall/client';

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

const opts = { contact: 'dev@example.test', version: '1.2.3' };

describe('createScryfallSource', () => {
	const tmpDirs: string[] = [];
	afterEach(async () => {
		await Promise.all(tmpDirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
	});

	it('sends the required User-Agent and Accept headers on every request', async () => {
		const { calls, fetchImpl } = fakeFetch(() => json({ data: [] }));
		const src = createScryfallSource({ ...opts, fetchImpl, minIntervalMs: 0 });
		await src.getBulkMeta();
		await src.getSets();
		expect(calls).toHaveLength(2);
		for (const c of calls) {
			expect(c.headers.get('user-agent')).toBe('Tapped/1.2.3 (+dev@example.test)');
			expect(c.headers.get('accept')).toBe('application/json');
		}
		expect(calls[0].url).toBe('https://api.scryfall.com/bulk-data');
		expect(calls[1].url).toBe('https://api.scryfall.com/sets');
	});

	it('getBulkMeta keeps only the three bulk types, with the fields we need', async () => {
		const { fetchImpl } = fakeFetch(() =>
			json({
				data: [
					{ type: 'oracle_cards', download_uri: 'https://x/o.json', updated_at: 'T1', size: 1 },
					{ type: 'unique_artwork', download_uri: 'https://x/u.json', updated_at: 'T2' },
					{ type: 'all_cards', download_uri: 'https://x/a.json', updated_at: 'T3' },
					{ type: 'rulings', download_uri: 'https://x/r.json', updated_at: 'T4' }
				]
			})
		);
		const src = createScryfallSource({ ...opts, fetchImpl, minIntervalMs: 0 });
		expect(await src.getBulkMeta()).toEqual([
			{ type: 'oracle_cards', download_uri: 'https://x/o.json', updated_at: 'T1' },
			{ type: 'all_cards', download_uri: 'https://x/a.json', updated_at: 'T3' },
			{ type: 'rulings', download_uri: 'https://x/r.json', updated_at: 'T4' }
		]);
	});

	it('getBulkMeta falls back to jsonl_download_uri (bulk-data without download_uri)', async () => {
		const { fetchImpl } = fakeFetch(() =>
			json({
				data: [
					{ type: 'oracle_cards', jsonl_download_uri: 'https://x/o.jsonl.gz', updated_at: 'T1' },
					{ type: 'all_cards', jsonl_download_uri: 'https://x/a.jsonl.gz', updated_at: 'T3' },
					{ type: 'rulings', jsonl_download_uri: 'https://x/r.jsonl.gz', updated_at: 'T4' }
				]
			})
		);
		const src = createScryfallSource({ ...opts, fetchImpl, minIntervalMs: 0 });
		expect((await src.getBulkMeta()).map((m) => m.download_uri)).toEqual([
			'https://x/o.jsonl.gz',
			'https://x/a.jsonl.gz',
			'https://x/r.jsonl.gz'
		]);
	});

	it('getSets returns the data array', async () => {
		const { fetchImpl } = fakeFetch(() => json({ data: [{ code: 'lea' }, { code: 'leb' }] }));
		const src = createScryfallSource({ ...opts, fetchImpl, minIntervalMs: 0 });
		expect(await src.getSets()).toEqual([{ code: 'lea' }, { code: 'leb' }]);
	});

	it('spaces consecutive requests by at least minIntervalMs (100 by default)', async () => {
		const { calls, fetchImpl } = fakeFetch(() => json({ data: [] }));
		const src = createScryfallSource({ ...opts, fetchImpl });
		await Promise.all([src.getSets(), src.getSets(), src.getBulkMeta()]);
		expect(calls).toHaveLength(3);
		// timers can fire a few ms early on a loaded machine: the point is the spacing, not the precision
		expect(calls[1].at - calls[0].at).toBeGreaterThanOrEqual(95);
		expect(calls[2].at - calls[1].at).toBeGreaterThanOrEqual(95);
	});

	it('retries a 503 three times with backoff, then succeeds', async () => {
		const { calls, fetchImpl } = fakeFetch((_c, n) =>
			n <= 3 ? json({}, 503) : json({ data: [] })
		);
		const src = createScryfallSource({ ...opts, fetchImpl, minIntervalMs: 0, retryBaseMs: 10 });
		expect(await src.getSets()).toEqual([]);
		expect(calls).toHaveLength(4);
		// backoff grows: 10ms, 20ms, 40ms between attempts
		expect(calls[1].at - calls[0].at).toBeGreaterThanOrEqual(9);
		expect(calls[2].at - calls[1].at).toBeGreaterThanOrEqual(19);
		expect(calls[3].at - calls[2].at).toBeGreaterThanOrEqual(39);
	});

	it('gives up after 3 retries and surfaces the error to the caller', async () => {
		const { calls, fetchImpl } = fakeFetch(() => json({}, 503));
		const src = createScryfallSource({ ...opts, fetchImpl, minIntervalMs: 0, retryBaseMs: 1 });
		await expect(src.getSets()).rejects.toThrow(/503/);
		expect(calls).toHaveLength(4);
	});

	it('does not retry a 404', async () => {
		const { calls, fetchImpl } = fakeFetch(() => json({}, 404));
		const src = createScryfallSource({ ...opts, fetchImpl, minIntervalMs: 0, retryBaseMs: 1 });
		await expect(src.getSets()).rejects.toThrow(/404/);
		expect(calls).toHaveLength(1);
	});

	it('download streams the body to the destination file', async () => {
		const dir = await mkdtemp(join(tmpdir(), 'tapped-dl-'));
		tmpDirs.push(dir);
		const dest = join(dir, 'out.json');
		const { calls, fetchImpl } = fakeFetch(() => new Response('[{"a":1}]'));
		const src = createScryfallSource({ ...opts, fetchImpl, minIntervalMs: 0 });
		await src.download('https://data.scryfall.io/o.json', dest);
		expect(await readFile(dest, 'utf8')).toBe('[{"a":1}]');
		expect(calls[0].headers.get('user-agent')).toBe('Tapped/1.2.3 (+dev@example.test)');
	});

	it('download turns a gzipped JSONL file into a JSON array file', async () => {
		const dir = await mkdtemp(join(tmpdir(), 'tapped-dl-'));
		tmpDirs.push(dir);
		const dest = join(dir, 'out.json');
		const body = gzipSync('{"a":1}\n{"b":"x\\ny"}\n\n{"c":[]}\n');
		const { fetchImpl } = fakeFetch(() => new Response(body));
		const src = createScryfallSource({ ...opts, fetchImpl, minIntervalMs: 0 });
		await src.download('https://data.scryfall.io/o-1.jsonl.gz', dest);
		expect(JSON.parse(await readFile(dest, 'utf8'))).toEqual([{ a: 1 }, { b: 'x\ny' }, { c: [] }]);
	});

	it('download writes an empty array for an empty JSONL file', async () => {
		const dir = await mkdtemp(join(tmpdir(), 'tapped-dl-'));
		tmpDirs.push(dir);
		const dest = join(dir, 'out.json');
		const { fetchImpl } = fakeFetch(() => new Response(gzipSync('')));
		const src = createScryfallSource({ ...opts, fetchImpl, minIntervalMs: 0 });
		await src.download('https://data.scryfall.io/o.jsonl.gz', dest);
		expect(JSON.parse(await readFile(dest, 'utf8'))).toEqual([]);
	});

	it('download rejects a non-http(s) uri without fetching', async () => {
		const { calls, fetchImpl } = fakeFetch(() => new Response(''));
		const src = createScryfallSource({ ...opts, fetchImpl, minIntervalMs: 0 });
		await expect(src.download('oracle_cards.json', '/tmp/never')).rejects.toThrow(/http/);
		expect(calls).toHaveLength(0);
	});
});
