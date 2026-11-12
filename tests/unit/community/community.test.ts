import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cleanTags } from '../../../src/lib/deck/tags.ts';
import { renderDeckImage } from '../../../src/lib/server/og/deck-image.ts';
import { readCommunityFilters } from '../../../src/lib/server/pages/community.ts';

describe('cleanTags', () => {
	it('known tags, in the list order, without repeats, at most three', () => {
		expect(cleanTags(['burn', 'aggro', 'burn'])).toEqual(['aggro', 'burn']);
		expect(cleanTags([])).toEqual([]);
		expect(cleanTags(['aggro', 'burn', 'combo', 'control'])).toBeNull();
		expect(cleanTags(['aggro', 'goodstuff'])).toBeNull();
		expect(cleanTags('aggro')).toBeNull();
	});
});

describe('readCommunityFilters', () => {
	it('reads the address; anything unknown falls back', () => {
		expect(
			readCommunityFilters(
				new URLSearchParams('format=modern&tag=burn&c=r&c=W&c=x&max=12,5&sort=cheap&page=3')
			)
		).toEqual({
			format: 'modern',
			tag: 'burn',
			colors: 'WR',
			maxPrice: 12.5,
			sort: 'cheap',
			page: 3
		});
		expect(readCommunityFilters(new URLSearchParams('format=nope&tag=nope&max=-1&page=0'))).toEqual(
			{ format: null, tag: null, colors: '', maxPrice: null, sort: 'recent', page: 1 }
		);
	});
});

describe('renderDeckImage', () => {
	it('a 1200×630 JPEG, also when the cover cannot be fetched', async () => {
		const font = async (file: string) =>
			(await readFile(resolve(import.meta.dirname, '../../../static/fonts', file)))
				.buffer as ArrayBuffer;
		const jpeg = await renderDeckImage(
			{
				name: 'Burn',
				subtitle: 'Deck Modern di Anna',
				identity: 'R',
				stats: '60 carte · 85,40 €',
				curve: [0, 12, 8, 4, 0, 0, 0, 0],
				cover: 'https://example.invalid/cover.jpg'
			},
			{
				regular: await font('inter-latin-400-normal.woff'),
				bold: await font('inter-latin-700-normal.woff')
			},
			async () => new Response(null, { status: 404 })
		);
		// JPEG start of image, and the size in the first frame header
		expect([jpeg[0], jpeg[1]]).toEqual([0xff, 0xd8]);
		const sof = jpeg.findIndex((b, i) => b === 0xff && jpeg[i + 1] === 0xc0);
		expect((jpeg[sof + 5] << 8) | jpeg[sof + 6]).toBe(630);
		expect((jpeg[sof + 7] << 8) | jpeg[sof + 8]).toBe(1200);
	});
});
