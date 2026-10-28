import { describe, expect, it } from 'vitest';
import { localeOfPath, safeNext } from '../../../src/lib/server/auth/next.ts';

describe('safeNext', () => {
	it('keeps paths of the site', () => {
		for (const path of ['/', '/it', '/en/search?q=t%3Acreature&page=2', '/it/deck/abc#stats'])
			expect(safeNext(path), path).toBe(path);
	});

	it('drops anything that could leave the site', () => {
		for (const raw of [
			null,
			'',
			'it/search',
			'//evil.example',
			'/\\evil.example',
			'/\\/evil.example',
			'https://evil.example',
			'javascript:alert(1)',
			'%2F%2Fevil.example',
			'/it\n/x',
			'/it\t/x',
			'/a\\b',
			'/' + 'x'.repeat(600)
		])
			expect(safeNext(raw), JSON.stringify(raw)).toBeNull();
	});
});

describe('localeOfPath', () => {
	it('reads the language prefix', () => {
		expect(localeOfPath('/it')).toBe('it');
		expect(localeOfPath('/en/search?q=a')).toBe('en');
		expect(localeOfPath('/it?x=1')).toBe('it');
		expect(localeOfPath('/items')).toBeNull();
		expect(localeOfPath('/')).toBeNull();
		expect(localeOfPath(null)).toBeNull();
	});
});
