import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { localizeHref } from '../../src/lib/paraglide/runtime.js';
import { runImport } from '../../src/lib/server/import/run-import.ts';
import { loadIndex } from '../../src/lib/server/index/build.ts';
import { listSetsByYear } from '../../src/lib/server/pages/sets.ts';
import {
	cardChunkCount,
	renderCardsSitemap,
	renderSetsSitemap,
	renderSitemapIndex,
	SITEMAP_CHUNK_SIZE,
	SITEMAP_MAX_URLS
} from '../../src/lib/server/pages/sitemap.ts';
import { createFakeSource } from '../fixtures/fake-source.ts';
import { withTestDb, type TestDbContext } from './setup';

const ORIGIN = 'https://grimorio.example';

let tmpDir: string;
beforeEach(async () => {
	tmpDir = await mkdtemp(join(tmpdir(), 'grimorio-sitemap-test-'));
});
afterEach(async () => {
	await rm(tmpDir, { recursive: true, force: true });
});

async function seed(ctx: TestDbContext) {
	const result = await runImport({
		db: ctx.db,
		sql: ctx.sql,
		source: createFakeSource(),
		tmpDir,
		today: '2026-10-26',
		retryBaseMs: 1
	});
	expect(result.status).toBe('succeeded');
	return loadIndex(ctx.db);
}

const locs = (xml: string) => [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]);

describe('sitemap', () => {
	it('the index lists the card chunks and the sets sitemap with absolute URLs', async () => {
		await withTestDb(async (ctx) => {
			const index = await seed(ctx);
			const xml = renderSitemapIndex(ORIGIN, index);
			expect(xml).toMatch(/^<\?xml version="1\.0" encoding="UTF-8"\?>/);
			expect(xml).toContain('<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
			expect(locs(xml)).toEqual([`${ORIGIN}/sitemap/cards-0.xml`, `${ORIGIN}/sitemap/sets.xml`]);
			expect(cardChunkCount(index)).toBe(1);
			expect(cardChunkCount(index, 10)).toBe(Math.ceil(visibleCards(index) / 10));
		});
	});

	it('a card chunk lists /it/card/... and /en/card/... with hreflang alternates', async () => {
		await withTestDb(async (ctx) => {
			const index = await seed(ctx);
			const xml = renderCardsSitemap(ORIGIN, index, 0)!;
			expect(xml).toContain('xmlns:xhtml="http://www.w3.org/1999/xhtml"');
			const all = locs(xml);
			expect(all.some((l) => l.startsWith(`${ORIGIN}/it/card/`))).toBe(true);
			expect(all.some((l) => l.startsWith(`${ORIGIN}/en/card/`))).toBe(true);
			// well-formed enough: every <url> closes, and no raw ampersands survive
			expect(xml.match(/<url>/g)?.length).toBe(xml.match(/<\/url>/g)?.length);
			expect(xml).not.toMatch(/&(?!amp;|lt;|gt;|quot;|apos;)/);
			// the prefix scheme is the one the site routes with
			const itLoc = all.find((l) => l.startsWith(`${ORIGIN}/it/card/`))!;
			const path = itLoc.slice(`${ORIGIN}/it`.length);
			for (const locale of ['it', 'en'] as const) {
				expect(all).toContain(`${ORIGIN}${localizeHref(path, { locale })}`);
			}
			// one URL per locale per card, each pointing to its alternates
			expect(all).toHaveLength(visibleCards(index) * 2);
			expect(xml).toContain(`<xhtml:link rel="alternate" hreflang="it" href="${ORIGIN}/it/card/`);
			expect(xml).toContain(`<xhtml:link rel="alternate" hreflang="en" href="${ORIGIN}/en/card/`);
			expect(xml).toContain(
				`<xhtml:link rel="alternate" hreflang="x-default" href="${ORIGIN}/en/card/`
			);
		});
	});

	it('omits extras and cards whose preferred printing is hidden', async () => {
		await withTestDb(async (ctx) => {
			const index = await seed(ctx);
			const hidden = index.cards.filter((c) => c.isExtra || c.printings[c.preferred]?.hidden);
			expect(hidden.length).toBeGreaterThan(0); // the fixtures hold a token and memorabilia
			const all = locs(renderCardsSitemap(ORIGIN, index, 0)!);
			for (const card of hidden) {
				const p = card.printings[card.preferred];
				if (!p) continue;
				expect(all).not.toContain(`${ORIGIN}/en/card/${p.set}/${encodeURIComponent(p.cn)}`);
			}
			expect(all.length).toBeLessThan(index.cards.length * 2);
		});
	});

	it('splits cards in chunks of at most SITEMAP_MAX_URLS URLs; out-of-range chunks are null', async () => {
		await withTestDb(async (ctx) => {
			const index = await seed(ctx);
			expect(SITEMAP_CHUNK_SIZE * 2).toBeLessThanOrEqual(SITEMAP_MAX_URLS); // 2 URLs per card
			expect(SITEMAP_MAX_URLS).toBeLessThanOrEqual(50_000);
			const size = 7;
			const count = cardChunkCount(index, size);
			expect(count).toBeGreaterThan(1);
			let urls = 0;
			for (let n = 0; n < count; n++) {
				const chunk = locs(renderCardsSitemap(ORIGIN, index, n, size)!);
				expect(chunk.length).toBeLessThanOrEqual(size * 2);
				urls += chunk.length;
			}
			expect(urls).toBe(visibleCards(index) * 2);
			expect(renderCardsSitemap(ORIGIN, index, count, size)).toBeNull();
			expect(renderCardsSitemap(ORIGIN, index, -1, size)).toBeNull();
		});
	});

	it('the sets sitemap lists the sets list and every set, in both locales', async () => {
		await withTestDb(async (ctx) => {
			await seed(ctx);
			const codes = (await listSetsByYear(ctx.db)).flatMap((y) => y.sets.map((s) => s.code));
			const xml = renderSetsSitemap(ORIGIN, codes);
			const all = locs(xml);
			expect(all).toEqual(expect.arrayContaining([`${ORIGIN}/it/sets`, `${ORIGIN}/en/sets`]));
			expect(all).toEqual(
				expect.arrayContaining([`${ORIGIN}/it/sets/tle`, `${ORIGIN}/en/sets/tle`])
			);
			expect(all).toHaveLength((codes.length + 1) * 2);
			expect(xml).toContain(
				`<xhtml:link rel="alternate" hreflang="it" href="${ORIGIN}/it/sets/tle"`
			);
		});
	});
});

function visibleCards(index: Awaited<ReturnType<typeof loadIndex>>): number {
	return index.cards.filter(
		(c) => !c.isExtra && c.printings[c.preferred] && !c.printings[c.preferred]!.hidden
	).length;
}
