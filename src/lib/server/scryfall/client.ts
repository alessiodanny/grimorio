import { createWriteStream } from 'node:fs';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import { createGunzip } from 'node:zlib';

export interface BulkMeta {
	type: 'oracle_cards' | 'all_cards' | 'rulings';
	download_uri: string;
	updated_at: string;
}

export interface ScryfallSource {
	getBulkMeta(): Promise<BulkMeta[]>;
	download(uri: string, destPath: string): Promise<void>;
	getSets(): Promise<unknown[]>;
}

/** The source plus a generic JSON getter, used by the fixture script. */
export interface ScryfallClient extends ScryfallSource {
	getJson<T = unknown>(url: string): Promise<T>;
}

export interface ScryfallSourceOptions {
	/** Email or URL sent in the User-Agent, as required by the Scryfall API guidelines. */
	contact: string;
	/** Application version (from package.json). */
	version: string;
	fetchImpl?: typeof fetch;
	/** Minimum delay between the start of two consecutive requests. Default 100 ms. */
	minIntervalMs?: number;
	/** First retry delay; doubles on every further retry. Default 500 ms. */
	retryBaseMs?: number;
}

const API = 'https://api.scryfall.com';
const BULK_TYPES: ReadonlySet<string> = new Set(['oracle_cards', 'all_cards', 'rulings']);
const MAX_RETRIES = 3;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Only transient failures are retried: rate limiting and server errors. */
const isRetryable = (status: number) => status === 429 || status >= 500;

/** JSON Lines (one object per line) → a top-level JSON array, streaming: the import reads arrays. */
function jsonLinesToArray(): Transform {
	let rest = '';
	let first = true;
	const decoder = new TextDecoder();
	const emit = (stream: Transform, line: string) => {
		if (line.trim() === '') return;
		stream.push(first ? `[${line}` : `,\n${line}`);
		first = false;
	};
	return new Transform({
		transform(chunk: Buffer, _enc, done) {
			const lines = (rest + decoder.decode(chunk, { stream: true })).split('\n');
			rest = lines.pop() ?? '';
			for (const line of lines) emit(this, line);
			done();
		},
		flush(done) {
			emit(this, rest + decoder.decode());
			this.push(first ? '[]' : ']');
			done();
		}
	});
}

export function createScryfallSource(opts: ScryfallSourceOptions): ScryfallClient {
	const fetchImpl = opts.fetchImpl ?? fetch;
	const minIntervalMs = opts.minIntervalMs ?? 100;
	const retryBaseMs = opts.retryBaseMs ?? 500;
	const headers = {
		'User-Agent': `Grimorio/${opts.version} (+${opts.contact})`,
		Accept: 'application/json'
	};

	// Requests (including retries) are serialised through this chain of start times.
	let gate: Promise<void> = Promise.resolve();
	let lastStart = -Infinity;
	function throttle(): Promise<void> {
		const turn = gate.then(async () => {
			const wait = lastStart + minIntervalMs - performance.now();
			if (wait > 0) await sleep(wait);
			lastStart = performance.now();
		});
		gate = turn.catch(() => undefined);
		return turn;
	}

	async function request(url: string): Promise<Response> {
		for (let attempt = 0; ; attempt++) {
			await throttle();
			const res = await fetchImpl(url, { headers });
			if (res.ok) return res;
			void res.body?.cancel();
			if (!isRetryable(res.status) || attempt >= MAX_RETRIES) {
				throw new Error(`Scryfall request failed: ${res.status} ${res.statusText} (${url})`);
			}
			await sleep(retryBaseMs * 2 ** attempt);
		}
	}

	async function getJson<T = unknown>(url: string): Promise<T> {
		return (await (await request(url)).json()) as T;
	}

	return {
		getJson,
		async getBulkMeta() {
			const { data } = await getJson<{ data: Array<Record<string, string>> }>(`${API}/bulk-data`);
			return data
				.filter((d) => BULK_TYPES.has(d.type))
				.map((d) => ({
					type: d.type as BulkMeta['type'],
					// Since 2026 bulk-data only lists gzipped JSON Lines files (`jsonl_download_uri`).
					download_uri: d.download_uri ?? d.jsonl_download_uri,
					updated_at: d.updated_at
				}));
		},
		async getSets() {
			return (await getJson<{ data: unknown[] }>(`${API}/sets`)).data;
		},
		async download(uri, destPath) {
			if (!/^https?:\/\//i.test(uri))
				throw new Error(`download expects an http(s) URI, got "${uri}"`);
			const res = await request(uri);
			if (!res.body) throw new Error(`Empty response body for ${uri}`);
			const body = Readable.fromWeb(res.body as NodeReadableStream);
			const path = new URL(uri).pathname;
			if (path.endsWith('.jsonl.gz')) {
				await pipeline(body, createGunzip(), jsonLinesToArray(), createWriteStream(destPath));
			} else {
				await pipeline(body, createWriteStream(destPath));
			}
		}
	};
}
