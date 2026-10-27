import type { RequestEvent } from '@sveltejs/kit';
import { describe, expect, it } from 'vitest';
import { routePath } from '#lib/routing.ts';
import { createRateLimiter } from '#lib/server/rate-limit.ts';
import { createRateLimitHandle } from '#lib/server/rate-limit-handle.ts';

function event(path: string, ip = '1.1.1.1') {
	return {
		url: new URL(path, 'http://localhost'),
		request: new Request('http://localhost' + path),
		getClientAddress: () => ip
	} as unknown as RequestEvent;
}

const pass = async () => new Response('ok');

function run(handle: ReturnType<typeof createRateLimitHandle>, path: string, ip?: string) {
	return handle({ event: event(path, ip), resolve: pass });
}

describe('routePath (reroute)', () => {
	const route = (path: string) => routePath(new URL(path, 'http://localhost'));

	it('toglie il prefisso di lingua alle pagine', () => {
		expect(route('/it/search')).toBe('/search');
		expect(route('/en/card/neo/1')).toBe('/card/neo/1');
		expect(route('/it')).toBe('/');
	});

	it('lascia invariato /api/* e non instrada /it|en/api/* sui file API', () => {
		expect(route('/api/search')).toBe('/api/search');
		expect(route('/it/api/search')).toBe('/it/api/search');
		expect(route('/en/api/cards/x')).toBe('/en/api/cards/x');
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

	it('non limita le pagine', async () => {
		const handle = make();
		for (let i = 0; i < 200; i++) expect((await run(handle, '/it/search')).status).toBe(200);
		expect((await run(handle, '/')).status).toBe(200);
	});

	it('conta per IP (cf-connecting-ip ha la precedenza)', async () => {
		const handle = make();
		for (let i = 0; i < 120; i++) await run(handle, '/api/x', '2.2.2.2');
		expect((await run(handle, '/api/x', '2.2.2.2')).status).toBe(429);
		expect((await run(handle, '/api/x', '3.3.3.3')).status).toBe(200);
		const viaCf = {
			...event('/api/x', '2.2.2.2'),
			request: new Request('http://localhost/api/x', { headers: { 'cf-connecting-ip': '4.4.4.4' } })
		} as unknown as RequestEvent;
		expect((await handle({ event: viaCf, resolve: pass })).status).toBe(200);
	});
});
