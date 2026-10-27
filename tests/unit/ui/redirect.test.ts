import { isRedirect } from '@sveltejs/kit';
import { describe, expect, it } from 'vitest';
import { pickLocale } from '#lib/ui/locale';
import { load } from '../../../src/routes/+page.server';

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
		request: new Request('http://localhost' + path, { headers })
	} as Parameters<typeof load>[0];
}

function redirectOf(fn: () => unknown): { status: number; location: string } {
	try {
		fn();
	} catch (e) {
		if (isRedirect(e)) return e;
		throw e;
	}
	throw new Error('nessun redirect');
}

describe('/ → /it | /en', () => {
	it('reindirizza con 302 secondo Accept-Language', () => {
		expect(redirectOf(() => load(event('/', 'it-IT,it;q=0.9')))).toEqual({
			status: 302,
			location: '/it'
		});
		expect(redirectOf(() => load(event('/', 'en-GB')))).toEqual({
			status: 302,
			location: '/en'
		});
	});

	it('senza Accept-Language o con lingua non supportata va a /en', () => {
		expect(redirectOf(() => load(event('/'))).location).toBe('/en');
		expect(redirectOf(() => load(event('/', 'de'))).location).toBe('/en');
	});

	it('non reindirizza la home localizzata', () => {
		expect(() => load(event('/it', 'en'))).not.toThrow();
		expect(() => load(event('/en', 'it'))).not.toThrow();
	});
});
