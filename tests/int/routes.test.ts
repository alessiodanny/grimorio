import { isHttpError } from '@sveltejs/kit';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SearchIndex } from '../../src/lib/server/index/build.ts';
import { useSeededDb } from './seed';

// Moduli che le route leggono da SvelteKit e dal processo: sostituiti con lo stato di prova.
const state = vi.hoisted(() => ({
	index: null as SearchIndex | null,
	db: null as unknown,
	site: undefined as string | undefined
}));
vi.mock('$app/env/public', () => ({
	get PUBLIC_SITE_URL() {
		return state.site;
	}
}));
vi.mock('#lib/server/index/holder.ts', () => ({ getIndex: () => state.index }));
vi.mock('#lib/server/db/index.ts', () => ({
	get db() {
		return state.db;
	}
}));

const { GET: getSitemapIndex } = await import('../../src/routes/sitemap.xml/+server.ts');
const { GET: getCardsSitemap } = await import('../../src/routes/sitemap/[chunk]/+server.ts');
const { GET: getSetsSitemap } = await import('../../src/routes/sitemap/sets.xml/+server.ts');
const { load: loadSetPage } = await import('../../src/routes/sets/[code]/+page.server.ts');

const seeded = useSeededDb();

beforeEach(() => {
	const { ctx, index } = seeded();
	state.index = index;
	state.db = ctx.db;
	state.site = 'https://tapped.example';
});

const url = (path: string) => new URL(path, 'http://internal.test:5173');
// Gli handler vedono solo `url` e `params`: il resto dell'evento non serve.
const call = <R>(handler: (event: never) => R, path: string, params: object = {}) =>
	handler({ url: url(path), params, locals: { user: null, sessionId: null } } as never);

/** Status HTTP con cui l'handler lancia `error()` (sincrono o in una promise). */
async function httpStatus(run: () => unknown): Promise<number> {
	try {
		await run();
	} catch (err) {
		if (isHttpError(err)) return err.status;
		throw err;
	}
	throw new Error('nessun errore HTTP');
}

describe('sitemap routes', () => {
	const cases = [
		['/sitemap.xml', getSitemapIndex, {}],
		['/sitemap/cards-0.xml', getCardsSitemap, { chunk: 'cards-0.xml' }],
		['/sitemap/sets.xml', getSetsSitemap, {}]
	] as const;

	it.each(cases)('%s: XML cacheabile per un giorno', async (path, handler, params) => {
		const response = await call(handler, path, params);
		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toMatch(/^application\/xml/);
		expect(response.headers.get('cache-control')).toBe('public, max-age=86400');
		expect(await response.text()).toMatch(/^<\?xml version="1\.0" encoding="UTF-8"\?>/);
	});

	it.each(cases)('%s: indice in caricamento -> 503 senza cache', async (path, handler, params) => {
		state.index = null;
		const response = await call(handler, path, params);
		expect(response.status).toBe(503);
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(response.headers.get('retry-after')).toBe('30');
	});

	it.each(cases)('%s: URL assoluti da PUBLIC_SITE_URL', async (path, handler, params) => {
		const xml = await (await call(handler, path, params)).text();
		const locs = [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]!);
		expect(locs.length).toBeGreaterThan(0);
		for (const loc of locs) expect(loc.startsWith('https://tapped.example/')).toBe(true);
	});

	it.each(cases)(
		'%s: senza PUBLIC_SITE_URL usa l’origine della richiesta',
		async (path, handler, params) => {
			state.site = undefined;
			const xml = await (await call(handler, path, params)).text();
			const locs = [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]!);
			expect(locs.length).toBeGreaterThan(0);
			for (const loc of locs) expect(loc.startsWith('http://internal.test:5173/')).toBe(true);
		}
	);

	it('l’indice elenca i blocchi di carte e quello delle espansioni', async () => {
		const xml = await (await call(getSitemapIndex, '/sitemap.xml')).text();
		expect(xml).toContain('<loc>https://tapped.example/sitemap/cards-0.xml</loc>');
		expect(xml).toContain('<loc>https://tapped.example/sitemap/sets.xml</loc>');
	});

	it('il blocco di carte ha le pagine /it/card e /en/card', async () => {
		const xml = await (
			await call(getCardsSitemap, '/sitemap/cards-0.xml', { chunk: 'cards-0.xml' })
		).text();
		expect(xml).toContain('<loc>https://tapped.example/it/card/');
		expect(xml).toContain('<loc>https://tapped.example/en/card/');
	});

	it.each([
		'cards-1.xml',
		'cards-999999.xml',
		'cards-.xml',
		'cards-x.xml',
		'cards-0',
		'sets',
		'..',
		'cards-1234567.xml'
	])('blocco "%s" inesistente o malformato -> 404', async (chunk) => {
		expect(await httpStatus(() => call(getCardsSitemap, `/sitemap/${chunk}`, { chunk }))).toBe(404);
	});

	it('un blocco malformato è un 404 anche con l’indice in caricamento', async () => {
		state.index = null;
		expect(await httpStatus(() => call(getCardsSitemap, '/sitemap/nope', { chunk: 'nope' }))).toBe(
			404
		);
	});
});

describe('/sets/[code] load', () => {
	it('un codice inesistente -> 404', async () => {
		expect(await httpStatus(() => call(loadSetPage, '/sets/nope', { code: 'nope' }))).toBe(404);
	});

	it('un codice noto -> intestazione e risultati di s:<codice> order:set', async () => {
		const setHeaders = vi.fn();
		const data = await loadSetPage({
			url: url('/sets/TLE'),
			params: { code: 'TLE' },
			setHeaders,
			locals: { user: null, sessionId: null }
		} as never);
		expect(data.set).toMatchObject({ code: 'tle', name: 'Avatar: The Last Airbender Eternal' });
		expect(data.results).toMatchObject({ state: 'ok', q: 's:tle order:set', page: 1 });
		if (data.results.state !== 'ok') throw new Error('atteso ok');
		expect(data.results.total).toBeGreaterThan(0);
		for (const row of data.results.results) expect(row.set).toBe('tle');
		expect(setHeaders).not.toHaveBeenCalled();
	});

	it('?page= e ?view= passano ai risultati, gli altri parametri no', async () => {
		const data = await loadSetPage({
			url: url('/sets/tle?page=2&view=grid&q=ignored&order=name'),
			params: { code: 'tle' },
			setHeaders: vi.fn(),
			locals: { user: null, sessionId: null }
		} as never);
		expect(data.results).toMatchObject({ q: 's:tle order:set', page: 2, view: 'grid' });
	});

	it('indice in caricamento -> stato loading e no-store (404 resta 404)', async () => {
		state.index = null;
		const setHeaders = vi.fn();
		const data = await loadSetPage({
			url: url('/sets/tle'),
			params: { code: 'tle' },
			setHeaders,
			locals: { user: null, sessionId: null }
		} as never);
		expect(data.results.state).toBe('loading');
		expect(setHeaders).toHaveBeenCalledWith({ 'cache-control': 'no-store' });
		expect(await httpStatus(() => call(loadSetPage, '/sets/nope', { code: 'nope' }))).toBe(404);
	});
});
