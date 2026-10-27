import type { RequestEvent } from '@sveltejs/kit';
import { describe, expect, it } from 'vitest';
import { healthApi } from '#lib/server/api/handlers.ts';
import { createRateLimiter } from '#lib/server/rate-limit.ts';
import { createRateLimitHandle } from '#lib/server/rate-limit-handle.ts';

describe('healthApi', () => {
	it('200 quando il database risponde', async () => {
		const result = await healthApi(async () => [{ ok: 1 }]);
		expect(result.status).toBe(200);
		expect(result.body).toEqual({ status: 'ok' });
		expect(result.headers?.['Cache-Control']).toBe('no-store');
	});

	it('503 quando il database non risponde, senza far trapelare l’errore', async () => {
		const result = await healthApi(async () => {
			throw new Error('connect ECONNREFUSED 10.0.0.5:5432');
		});
		expect(result.status).toBe(503);
		expect(JSON.stringify(result.body)).not.toContain('ECONNREFUSED');
		expect(result.headers?.['Cache-Control']).toBe('no-store');
	});
});

describe('rate limit e /api/health', () => {
	it('non limita /api/health e non chiede l’indirizzo del client (senza X-Forwarded-For fallirebbe)', async () => {
		const handle = createRateLimitHandle(
			createRateLimiter({ limit: 1, windowMs: 60_000 }),
			() => 1
		);
		const event = {
			url: new URL('http://localhost/api/health'),
			request: new Request('http://localhost/api/health'),
			route: { id: '/api/health' },
			getClientAddress: () => {
				throw new Error('Address header was specified with ADDRESS_HEADER but is absent');
			}
		} as unknown as RequestEvent;
		for (let i = 0; i < 5; i++) {
			const res = await handle({ event, resolve: async () => new Response('ok') });
			expect(res.status).toBe(200);
		}
	});
});
