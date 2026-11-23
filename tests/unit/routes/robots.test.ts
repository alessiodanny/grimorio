import type { RequestEvent } from '@sveltejs/kit';
import { describe, expect, it, vi } from 'vitest';
import { handleParaglide } from '#lib/server/paraglide-handle.ts';
import { renderRobotsTxt } from '#lib/server/pages/robots.ts';

const env = vi.hoisted(() => ({ site: undefined as string | undefined }));
vi.mock('$app/env/public', () => ({
	get PUBLIC_SITE_URL() {
		return env.site;
	}
}));
const { GET } = await import('../../../src/routes/robots.txt/+server.ts');

const get = (origin = 'http://internal.test:5173') =>
	GET({ url: new URL('/robots.txt', origin) } as never) as Response;

describe('robots.txt', () => {
	it('points to the sitemap and keeps crawlers off the search results and the suggestions page', () => {
		expect(renderRobotsTxt('https://tapped.example')).toBe(
			[
				'User-agent: *',
				'Disallow: /it/search',
				'Disallow: /en/search',
				'Disallow: /it/feedback',
				'Disallow: /en/feedback',
				'',
				'Sitemap: https://tapped.example/sitemap.xml',
				''
			].join('\n')
		);
	});

	it('uses PUBLIC_SITE_URL, else the request origin', async () => {
		env.site = 'https://tapped.example';
		const res = get();
		expect(res.headers.get('content-type')).toBe('text/plain; charset=utf-8');
		expect(await res.text()).toContain('Sitemap: https://tapped.example/sitemap.xml');
		env.site = undefined;
		expect(await get().text()).toContain('Sitemap: http://internal.test:5173/sitemap.xml');
	});

	it('is not localized: a browser opening it is not redirected to /it or /en', async () => {
		const url = new URL('/robots.txt', 'http://localhost');
		const resolve = vi.fn(async () => new Response('ok'));
		const event = {
			url,
			request: new Request(url, { headers: { 'sec-fetch-dest': 'document' } })
		} as unknown as RequestEvent;
		const response = await handleParaglide({ event, resolve });
		expect(response.headers.get('location')).toBeNull();
		expect(resolve).toHaveBeenCalledOnce();
	});
});
