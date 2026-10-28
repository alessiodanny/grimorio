import { describe, expect, it } from 'vitest';
import { nlApi } from '../../../src/lib/server/api/handlers.ts';
import type { NlResult } from '../../../src/lib/server/nl/service.ts';

const answering = (result: NlResult) => {
	const calls: unknown[][] = [];
	const translate = async (...args: unknown[]) => {
		calls.push(args);
		return result;
	};
	return { calls, translate };
};

describe('nlApi', () => {
	it('rejects a missing, empty or too long phrase and an unknown locale', async () => {
		const { calls, translate } = answering({ status: 'ok' });
		for (const body of [
			null,
			{},
			{ text: '  ', locale: 'it' },
			{ text: 'x'.repeat(301), locale: 'it' },
			{ text: 'elves', locale: 'fr' },
			{ text: 3, locale: 'en' }
		]) {
			expect((await nlApi(translate, body, 'ip')).status, JSON.stringify(body)).toBe(400);
		}
		expect(calls).toEqual([]);
	});

	it('passes the trimmed phrase, the locale and the IP to the service', async () => {
		const { calls, translate } = answering({
			status: 'ok',
			query: 't:dragon c:r',
			explanation: 'Red dragons.',
			cached: false
		});
		const res = await nlApi(translate, { text: '  red dragons ', locale: 'en' }, '9.9.9.9');
		expect(calls).toEqual([['red dragons', 'en', '9.9.9.9']]);
		expect(res).toEqual({
			status: 200,
			body: { status: 'ok', query: 't:dragon c:r', explanation: 'Red dragons.', cached: false },
			headers: undefined
		});
	});

	it('maps every state to its HTTP status, with Retry-After when limited', async () => {
		const expected: [NlResult, number][] = [
			[{ status: 'unsupported', explanation: 'x' }, 200],
			[{ status: 'invalid', query: 'x', error: 'y' }, 200],
			[{ status: 'limited', retryAfterS: 120 }, 429],
			[{ status: 'budget' }, 503],
			[{ status: 'error' }, 502]
		];
		for (const [result, status] of expected) {
			const res = await nlApi(answering(result).translate, { text: 'x', locale: 'it' }, 'ip');
			expect(res.status, result.status).toBe(status);
			expect(res.body).not.toHaveProperty('retryAfterS');
		}
		const limited = await nlApi(
			answering({ status: 'limited', retryAfterS: 120 }).translate,
			{ text: 'x', locale: 'it' },
			'ip'
		);
		expect(limited.headers).toEqual({ 'Retry-After': '120' });
	});

	it('is a 404 when the mode is off', async () => {
		expect(await nlApi(null, { text: 'x', locale: 'it' }, 'ip')).toEqual({
			status: 404,
			body: { status: 'disabled' }
		});
	});
});
