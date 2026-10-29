import { describe, expect, it } from 'vitest';
import { parseAdminAccounts } from '../../../src/lib/server/auth/admin.ts';
import { readFeedbackForm, safePage } from '../../../src/lib/server/feedback/repo.ts';

const form = (fields: Record<string, string>) => {
	const data = new FormData();
	for (const [k, v] of Object.entries(fields)) data.set(k, v);
	return data;
};

describe('safePage', () => {
	it('keeps a path of this site, never another site or odd characters', () => {
		expect(safePage('/it/buy?deck=abc')).toBe('/it/buy?deck=abc');
		expect(safePage('  /it/card/fdc/163  ')).toBe('/it/card/fdc/163');
		for (const bad of [
			'//evil.example',
			'https://evil.example',
			'it/buy',
			'/a b',
			'/a\\b',
			'',
			null,
			3
		])
			expect(safePage(bad)).toBeNull();
		expect(safePage(`/${'x'.repeat(300)}`)).toBeNull();
	});
});

describe('readFeedbackForm', () => {
	it('cleans the fields: kind, trimmed text with \\n, empty contact as null, safe page', () => {
		expect(
			readFeedbackForm(
				form({
					kind: 'problem',
					message: '  Il carrello\r\nè vuoto  ',
					contact: ' ',
					page: '/it/buy'
				})
			)
		).toEqual({
			ok: true,
			value: { kind: 'problem', message: 'Il carrello\nè vuoto', contact: null, page: '/it/buy' }
		});
		// an unknown kind is an idea; a page of another site is dropped
		expect(readFeedbackForm(form({ kind: 'spam', message: 'x', page: '//evil' }))).toMatchObject({
			ok: true,
			value: { kind: 'idea', page: null }
		});
	});

	it('refuses an empty message, a long one and a long contact', () => {
		expect(readFeedbackForm(form({ message: '   ' }))).toEqual({ ok: false, error: 'empty' });
		expect(readFeedbackForm(form({ message: 'x'.repeat(2001) }))).toEqual({
			ok: false,
			error: 'too-long'
		});
		// characters, not UTF-16 units: 2000 emoji fit
		expect(readFeedbackForm(form({ message: '🃏'.repeat(2000) })).ok).toBe(true);
		expect(readFeedbackForm(form({ message: 'ok', contact: 'c'.repeat(201) }))).toEqual({
			ok: false,
			error: 'contact-too-long'
		});
	});
});

describe('parseAdminAccounts', () => {
	it('provider:id separated by commas; the rest is ignored', () => {
		expect(parseAdminAccounts(' google:123 , discord:456,broken,:789,fake: ')).toEqual([
			{ provider: 'google', id: '123' },
			{ provider: 'discord', id: '456' }
		]);
		expect(parseAdminAccounts(undefined)).toEqual([]);
	});
});
