import { describe, expect, it } from 'vitest';
import {
	createUsageCounter,
	isBot,
	sectionOf,
	type UsageRow
} from '../../../src/lib/server/usage/counter.ts';
import { createUsageHandle } from '../../../src/lib/server/usage/handle.ts';

describe('sectionOf', () => {
	it('maps page routes to sections and leaves out what is not counted', () => {
		expect(sectionOf('/')).toBe('home');
		expect(sectionOf('/card/[set]/[number]/[[lang]]')).toBe('card');
		expect(sectionOf('/deck/[id]/[[slug]]')).toBe('deck');
		expect(sectionOf('/deck/[id]/budget')).toBe('budget');
		expect(sectionOf('/deck/[id]/prova')).toBe('trial');
		expect(sectionOf('/collection/import')).toBe('collection');
		expect(sectionOf('/something-new')).toBe('other');
		for (const off of ['/api/search', '/admin/stats', '/auth/fake', '/login', '/sitemap.xml', null])
			expect(sectionOf(off)).toBeNull();
	});
});

describe('isBot', () => {
	it('crawlers, link previews, tools and requests without a user agent', () => {
		const chrome =
			'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';
		expect(isBot(chrome)).toBe(false);
		for (const ua of [
			'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
			'WhatsApp/2.23.20.0',
			'Mozilla/5.0 (compatible; Discordbot/2.0)',
			'curl/8.4.0',
			'Mozilla/5.0 HeadlessChrome/130.0',
			null
		])
			expect(isBot(ua)).toBe(true);
	});
});

describe('createUsageCounter', () => {
	it('adds per day and metric, and writes once per flush', async () => {
		const written: UsageRow[][] = [];
		const counter = createUsageCounter(async (rows) => void written.push(rows));
		const day = new Date('2026-11-12T10:00:00Z');
		counter.add('page:card', day);
		counter.add('page:card', day);
		counter.add('search', new Date('2026-11-13T00:00:01Z'));
		await counter.flush();
		await counter.flush();
		expect(written).toEqual([
			[
				{ date: '2026-11-12', metric: 'page:card', count: 2 },
				{ date: '2026-11-13', metric: 'search', count: 1 }
			]
		]);
		expect(counter.pending()).toEqual([]);
	});

	it('keeps the counts when the write fails, for the next try', async () => {
		let fail = true;
		const written: UsageRow[] = [];
		const counter = createUsageCounter(async (rows) => {
			if (fail) throw new Error('db down');
			written.push(...rows);
		});
		const day = new Date('2026-11-12T10:00:00Z');
		counter.add('page:home', day);
		await expect(counter.flush()).rejects.toThrow('db down');
		counter.add('page:home', day);
		fail = false;
		await counter.flush();
		expect(written).toEqual([{ date: '2026-11-12', metric: 'page:home', count: 2 }]);
	});
});

describe('createUsageHandle', () => {
	const browser = 'Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15';
	async function run(
		over: { routeId?: string | null; url?: string; method?: string; ua?: string | null } = {},
		response = new Response('<html></html>', { headers: { 'content-type': 'text/html' } }),
		isDataRequest = false
	) {
		const counter = createUsageCounter(async () => {});
		const handle = createUsageHandle(counter);
		const headers = new Headers();
		const ua = over.ua === undefined ? browser : over.ua;
		if (ua) headers.set('user-agent', ua);
		const event = {
			route: { id: over.routeId === undefined ? '/search' : over.routeId },
			url: new URL(over.url ?? 'https://tapped.example/it/search?q=bolt'),
			request: new Request(over.url ?? 'https://tapped.example/it/search?q=bolt', {
				method: over.method ?? 'GET',
				headers
			}),
			isDataRequest
		};
		await handle({ event, resolve: async () => response } as never);
		return counter.pending().map((r) => `${r.metric}=${r.count}`);
	}

	it('a page view of the section, and a search when the results have a query', async () => {
		expect(await run()).toEqual(['page:search=1', 'search=1']);
		expect(await run({ url: 'https://tapped.example/it/search' })).toEqual(['page:search=1']);
		// a navigation in the browser asks for the data, not the HTML
		expect(
			await run({ routeId: '/card/[set]/[number]/[[lang]]' }, Response.json({}), true)
		).toEqual(['page:card=1']);
	});

	it('nothing for errors, other methods, endpoints and uncounted routes; bots apart', async () => {
		expect(
			await run({}, new Response('', { status: 404, headers: { 'content-type': 'text/html' } }))
		).toEqual([]);
		expect(await run({ method: 'POST' })).toEqual([]);
		expect(await run({ routeId: '/deck/[id]/export' }, new Response('4 Lightning Bolt'))).toEqual(
			[]
		);
		expect(await run({ routeId: '/admin/stats' })).toEqual([]);
		expect(await run({ ua: 'Googlebot/2.1' })).toEqual(['bots=1']);
	});
});
