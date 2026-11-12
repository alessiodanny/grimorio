import { isRedirect } from '@sveltejs/kit';
import { describe, expect, it, vi } from 'vitest';
import { pickLocale } from '#lib/ui/locale';
import { load } from '../../../src/routes/+page.server';

// The loader imports the database client, which needs DATABASE_URL just to load; these tests never get to
// it (no one is signed in), and CI runs the unit tests without a database.
vi.mock('#lib/server/db/index.ts', () => ({ db: {} }));

describe('pickLocale', () => {
	it('sceglie la lingua supportata con q più alto', () => {
		expect(pickLocale('it-IT,it;q=0.9')).toBe('it');
		expect(pickLocale('en-US,en;q=0.9,it;q=0.8')).toBe('en');
		expect(pickLocale('de,it;q=0.5')).toBe('it');
		expect(pickLocale('it;q=0.3,en;q=0.7')).toBe('en');
	});

	it('predefinito en', () => {
		expect(pickLocale('de')).toBe('en');
		expect(pickLocale(null)).toBe('en');
		expect(pickLocale('')).toBe('en');
		expect(pickLocale('*')).toBe('en');
	});

	it('ignora lingue con q=0 e valori malformati', () => {
		expect(pickLocale('it;q=0,en')).toBe('en');
		expect(pickLocale(';;;,,it')).toBe('it');
		expect(pickLocale('it;q=abc,en;q=0.1')).toBe('en');
	});
});

function event(path: string, acceptLanguage?: string) {
	const headers = acceptLanguage ? { 'accept-language': acceptLanguage } : undefined;
	return {
		url: new URL(path, 'http://localhost'),
		request: new Request('http://localhost' + path, { headers }),
		setHeaders: () => {},
		locals: { user: null, sessionId: null }
	} as Parameters<typeof load>[0];
}

async function redirectOf(fn: () => unknown): Promise<{ status: number; location: string }> {
	try {
		await fn();
	} catch (e) {
		if (isRedirect(e)) return e;
		throw e;
	}
	throw new Error('nessun redirect');
}

describe('/ → /it | /en', () => {
	it('reindirizza con 302 secondo Accept-Language', async () => {
		expect(await redirectOf(() => load(event('/', 'it-IT,it;q=0.9')))).toEqual({
			status: 302,
			location: '/it'
		});
		expect(await redirectOf(() => load(event('/', 'en-GB')))).toEqual({
			status: 302,
			location: '/en'
		});
	});

	it('senza Accept-Language o con lingua non supportata va a /en', async () => {
		expect((await redirectOf(() => load(event('/')))).location).toBe('/en');
		expect((await redirectOf(() => load(event('/', 'de')))).location).toBe('/en');
	});

	it('non reindirizza la home localizzata: senza indice mostra il caricamento, senza carta', async () => {
		expect(await load(event('/it', 'en'))).toEqual({
			loading: true,
			card: null,
			shortcuts: null,
			community: []
		});
		expect(await load(event('/en', 'it'))).toEqual({
			loading: true,
			card: null,
			shortcuts: null,
			community: []
		});
	});

	it('la home non si conserva in cache (la carta cambia a ogni richiesta)', async () => {
		const headers: Record<string, string>[] = [];
		const e = { ...event('/it'), setHeaders: (h: Record<string, string>) => headers.push(h) };
		await load(e as Parameters<typeof load>[0]);
		expect(headers).toEqual([{ 'cache-control': 'no-store' }]);
	});
});
