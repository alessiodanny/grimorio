import { describe, expect, it } from 'vitest';
import { nlBanner } from '../../../src/lib/server/pages/nl-banner.ts';

const service = {
	async explanationFor(text: string, locale: 'it' | 'en') {
		return text === 'draghi rossi' && locale === 'it'
			? { query: 't:dragon c:r', explanation: 'Draghi rossi.' }
			: null;
	}
};

describe('nlBanner', () => {
	it('is null without a phrase', async () => {
		expect(await nlBanner(service, null, 'it', 't:dragon c:r')).toBeNull();
		expect(await nlBanner(service, '   ', 'it', 't:dragon c:r')).toBeNull();
	});

	it('shows phrase, query and the cached explanation', async () => {
		expect(await nlBanner(service, 'draghi rossi', 'it', 't:dragon c:r')).toEqual({
			phrase: 'draghi rossi',
			query: 't:dragon c:r',
			explanation: 'Draghi rossi.'
		});
	});

	it('shows only phrase and query when the cache has no explanation, or the query was edited', async () => {
		expect(await nlBanner(service, 'draghi rossi', 'en', 't:dragon c:r')).toEqual({
			phrase: 'draghi rossi',
			query: 't:dragon c:r',
			explanation: null
		});
		// the URL query no longer is the translation: its explanation would describe something else
		expect(await nlBanner(service, 'draghi rossi', 'it', 't:dragon c:r pow>5')).toMatchObject({
			query: 't:dragon c:r pow>5',
			explanation: null
		});
	});

	it('works with the mode off (no service)', async () => {
		expect(await nlBanner(null, 'draghi rossi', 'it', 't:dragon')).toEqual({
			phrase: 'draghi rossi',
			query: 't:dragon',
			explanation: null
		});
	});
});
