import type { RequestEvent } from '@sveltejs/kit';
import { describe, expect, it } from 'vitest';
import { routePath } from '#lib/routing.ts';
import { createRateLimiter } from '#lib/server/rate-limit.ts';
import { createRateLimitHandle } from '#lib/server/rate-limit-handle.ts';

function event(path: string, ip = '1.1.1.1', routeId: string | null = null) {
	return {
		url: new URL(path, 'http://localhost'),
		request: new Request('http://localhost' + path),
		route: { id: routeId },
		getClientAddress: () => ip
	} as unknown as RequestEvent;
}

const pass = async () => new Response('ok');

function run(
	handle: ReturnType<typeof createRateLimitHandle>,
	path: string,
	ip?: string,
	routeId?: string | null
) {
	return handle({ event: event(path, ip, routeId), resolve: pass });
}

describe('routePath (reroute)', () => {
	const route = (path: string) => routePath(new URL(path, 'http://localhost'));

	it('toglie il prefisso di lingua alle pagine', () => {
		expect(route('/it/search')).toBe('/search');
		expect(route('/en/card/neo/1')).toBe('/card/neo/1');
		expect(route('/it')).toBe('/');
	});

	it('lascia invariate le sitemap (non localizzate)', () => {
		expect(route('/sitemap.xml')).toBe('/sitemap.xml');
		expect(route('/sitemap/cards-0.xml')).toBe('/sitemap/cards-0.xml');
	});

	it('lascia invariato /api/* e non instrada /it|en/api/* sui file API', () => {
		expect(route('/api/search')).toBe('/api/search');
		expect(route('/it/api/search')).toBe('/it/api/search');
		expect(route('/en/api/cards/x')).toBe('/en/api/cards/x');
	});

	it('vale anche per le varianti con %xx (SvelteKit decodifica prima di scegliere la route)', () => {
		expect(route('/%61pi/search')).toBe('/%61pi/search'); // = /api/search, resta l'API
		expect(route('/it/%61pi/search')).toBe('/it/%61pi/search'); // 404 come /it/api/search
		expect(route('/en/%2561pi/x')).toBe('/%2561pi/x'); // %25 → resta '%61pi', è una pagina
	});
});

describe('createRateLimitHandle', () => {
	const make = () =>
		createRateLimitHandle(createRateLimiter({ limit: 120, windowMs: 60_000 }), () => 1000);

	it('limita /api/*: la 121ª richiesta è 429 con Retry-After', async () => {
		const handle = make();
		for (let i = 0; i < 120; i++) expect((await run(handle, '/api/search?q=a')).status).toBe(200);
		const blocked = await run(handle, '/api/search?q=a');
		expect(blocked.status).toBe(429);
		expect(blocked.headers.get('Retry-After')).toBe('60');
	});

	it('limita anche i percorsi API localizzati', async () => {
		const handle = make();
		for (let i = 0; i < 120; i++) await run(handle, '/it/api/search');
		expect((await run(handle, '/api/search')).status).toBe(429);
		expect((await run(handle, '/en/api/search')).status).toBe(429);
	});

	it('limita le varianti percent-encoded di /api/*', async () => {
		for (const path of ['/%61pi/search', '/it/%61pi/search', '/a%70i/x']) {
			const handle = make();
			for (let i = 0; i < 120; i++) await run(handle, path);
			expect((await run(handle, path)).status).toBe(429);
		}
	});

	it('decide sulla route scelta: id /api/* limitato, route di pagina no', async () => {
		const handle = make();
		for (let i = 0; i < 120; i++) await run(handle, '/qualunque', undefined, '/api/search');
		expect((await run(handle, '/qualunque', undefined, '/api/search')).status).toBe(429);
		const pages = make();
		for (let i = 0; i < 200; i++)
			expect((await run(pages, '/it/search', undefined, '/search')).status).toBe(200);
	});

	it('non limita le pagine', async () => {
		const handle = make();
		for (let i = 0; i < 200; i++) expect((await run(handle, '/it/search')).status).toBe(200);
		expect((await run(handle, '/')).status).toBe(200);
	});

	it('non limita le sitemap, che non sono API', async () => {
		const handle = make();
		for (const [path, routeId] of [
			['/sitemap.xml', '/sitemap.xml'],
			['/sitemap/cards-0.xml', '/sitemap/[chunk]'],
			['/sitemap/sets.xml', '/sitemap/sets.xml']
		] as const) {
			for (let i = 0; i < 200; i++)
				expect((await run(handle, path, undefined, routeId)).status).toBe(200);
		}
	});

	it('conta per IP, quello di getClientAddress (adapter-node, da Caddy)', async () => {
		const handle = make();
		for (let i = 0; i < 120; i++) await run(handle, '/api/x', '2.2.2.2');
		expect((await run(handle, '/api/x', '2.2.2.2')).status).toBe(429);
		expect((await run(handle, '/api/x', '3.3.3.3')).status).toBe(200);
	});

	it('ignora un cf-connecting-ip scritto dal client', async () => {
		const handle = make();
		const spoofed = (n: number) =>
			({
				...event('/api/x', '2.2.2.2'),
				request: new Request('http://localhost/api/x', {
					headers: { 'cf-connecting-ip': `4.4.4.${n}` }
				})
			}) as unknown as RequestEvent;
		for (let i = 0; i < 120; i++) await handle({ event: spoofed(i), resolve: pass });
		expect((await handle({ event: spoofed(200), resolve: pass })).status).toBe(429);
	});
});
