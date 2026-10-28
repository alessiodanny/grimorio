import type { RequestEvent } from '@sveltejs/kit';
import { describe, expect, it, vi } from 'vitest';
import { handleParaglide } from '#lib/server/paraglide-handle.ts';

/** `navigation`: come un browser che apre l'indirizzo (`Sec-Fetch-Dest: document`), l'unico caso in cui Paraglide reindirizza. */
async function run(path: string, navigation = true) {
	const url = new URL(path, 'http://localhost');
	const resolve = vi.fn(async () => new Response('ok'));
	const event = {
		url,
		request: new Request(url, { headers: navigation ? { 'sec-fetch-dest': 'document' } : {} })
	} as unknown as RequestEvent;
	const response = await handleParaglide({ event, resolve });
	return { response, resolve };
}

describe('handleParaglide', () => {
	it('lascia passare le sitemap aperte da un browser senza reindirizzarle a /it o /en', async () => {
		for (const path of [
			'/sitemap.xml',
			'/sitemap/cards-0.xml',
			'/sitemap/cards-12.xml',
			'/sitemap/sets.xml'
		]) {
			const { response, resolve } = await run(path);
			expect(response.status, path).toBe(200);
			expect(response.headers.get('location'), path).toBeNull();
			expect(resolve, path).toHaveBeenCalledOnce();
		}
	});

	it('come /api/*, esclusa dal middleware (anche aperta da un browser)', async () => {
		const { response } = await run('/api/search?q=a');
		expect(response.status).toBe(200);
	});

	it('lascia passare i ritorni OAuth senza prefisso di lingua (URL registrati presso i provider)', async () => {
		for (const path of ['/auth/google', '/auth/google/callback?code=x&state=y', '/auth/fake']) {
			const { response, resolve } = await run(path);
			expect(response.status, path).toBe(200);
			expect(resolve, path).toHaveBeenCalledOnce();
		}
	});

	it('una pagina senza prefisso aperta da un browser, invece, viene reindirizzata (la prova che l’esclusione serve)', async () => {
		const { response, resolve } = await run('/search?q=a');
		expect(response.status).toBe(307);
		expect(response.headers.get('location')).toBe('http://localhost/en/search?q=a');
		expect(resolve).not.toHaveBeenCalled();
	});

	it('/ passa senza middleware (lo reindirizza la pagina)', async () => {
		const { response, resolve } = await run('/');
		expect(response.status).toBe(200);
		expect(resolve).toHaveBeenCalledOnce();
	});

	it('le pagine con prefisso passano', async () => {
		const { response } = await run('/it/sets');
		expect(response.status).toBe(200);
	});
});
