import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { readCardmarketPrices, readScryfallIds } from '../../../src/lib/server/prices/mtgjson.ts';

/** A gzip JSON file in a fresh temp directory; `truncate` cuts that many bytes off the end. */
async function gz(json: unknown, { truncate = 0 } = {}): Promise<string> {
	const bytes = gzipSync(JSON.stringify(json));
	const path = join(await mkdtemp(join(tmpdir(), 'mtgjson-')), 'file.json.gz');
	await writeFile(path, truncate ? bytes.subarray(0, bytes.length - truncate) : bytes);
	return path;
}

describe('readScryfallIds', () => {
	it('maps uuid to scryfallId and skips the ones without', async () => {
		const path = await gz({
			meta: {},
			data: {
				u1: { identifiers: { scryfallId: 's1', mcmId: '5' } },
				u2: { identifiers: { mcmId: '6' } }
			}
		});
		expect(await readScryfallIds(path)).toEqual(new Map([['u1', 's1']]));
	});
});

describe('readCardmarketPrices', () => {
	it('yields the Cardmarket retail series only', async () => {
		const path = await gz({
			meta: {},
			data: {
				u1: {
					paper: {
						cardmarket: {
							retail: { normal: { '2026-08-01': 1.5 }, foil: { '2026-08-01': 4 } },
							currency: 'EUR'
						},
						tcgplayer: { retail: { normal: { '2026-08-01': 2 } } }
					}
				},
				u2: { paper: { tcgplayer: { retail: { normal: { '2026-08-01': 2 } } } } },
				u3: { mtgo: {} }
			}
		});
		const out = [];
		for await (const item of readCardmarketPrices(path)) out.push(item);
		expect(out).toEqual([
			{ uuid: 'u1', series: { normal: { '2026-08-01': 1.5 }, foil: { '2026-08-01': 4 } } }
		]);
	});

	it('a truncated gzip file rejects', async () => {
		const path = await gz({ meta: {}, data: { u1: {} } }, { truncate: 10 });
		await expect(async () => {
			for await (const item of readCardmarketPrices(path)) void item;
		}).rejects.toThrow(/unexpected end of file/i);
	});
});
