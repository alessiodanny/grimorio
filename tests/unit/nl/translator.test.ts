import { describe, expect, it } from 'vitest';
import type { NlConfig } from '../../../src/lib/server/nl/config.ts';
import { buildSystemPrompt } from '../../../src/lib/server/nl/prompt.ts';
import { createClaudeTranslator } from '../../../src/lib/server/nl/translator.ts';

const KEY = 'sk-ant-secret-key';
const config = (model = 'claude-haiku-5-5'): NlConfig => ({
	apiKey: KEY,
	model,
	effort: 'low',
	perHour: 10,
	dailyBudgetUsd: 1
});

interface Captured {
	url: string;
	headers: Headers;
	body: Record<string, unknown>;
}

const usage = {
	input_tokens: 40,
	output_tokens: 60,
	cache_read_input_tokens: 2500,
	cache_creation_input_tokens: 0
};

function message(text: string, over: Record<string, unknown> = {}) {
	return {
		id: 'msg_1',
		type: 'message',
		role: 'assistant',
		model: 'claude-haiku-5-5',
		content: [
			{ type: 'thinking', thinking: '', signature: 'sig' },
			{ type: 'text', text }
		],
		stop_reason: 'end_turn',
		stop_sequence: null,
		usage,
		...over
	};
}

function fakeFetch(respond: (call: Captured) => Response) {
	const calls: Captured[] = [];
	const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const call = {
			url: String(input),
			headers: new Headers(init?.headers),
			body: JSON.parse(String(init?.body ?? '{}'))
		};
		calls.push(call);
		return respond(call);
	}) as typeof fetch;
	return { calls, fetchImpl };
}

const json = (body: unknown, status = 200) =>
	new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const okText = JSON.stringify({
	status: 'ok',
	query: 't:elf c:g',
	explanation: 'Elfi verdi.'
});

describe('createClaudeTranslator', () => {
	it('sends the cached system prompt, the schema and the effort', async () => {
		const { calls, fetchImpl } = fakeFetch(() => json(message(okText)));
		const result = await createClaudeTranslator(config(), { fetch: fetchImpl }).translate(
			'elfi verdi',
			'it'
		);

		expect(result.translation).toEqual({
			status: 'ok',
			query: 't:elf c:g',
			explanation: 'Elfi verdi.'
		});
		expect(result.usage).toEqual(usage);
		expect(result.model).toBe('claude-haiku-5-5');
		expect(result.latencyMs).toBeGreaterThanOrEqual(0);

		const { body } = calls[0];
		expect(calls[0].headers.get('authorization')).toBe(`Bearer ${KEY}`); // SDK 1.x sends the key as a bearer token
		expect(body.model).toBe('claude-haiku-5-5');
		expect(body.system).toEqual([
			{ type: 'text', text: buildSystemPrompt().text, cache_control: { type: 'ephemeral' } }
		]);
		expect(body.output_config).toMatchObject({
			effort: 'low',
			format: { type: 'json_schema' }
		});
		const schema = (body.output_config as { format: { schema: Record<string, unknown> } }).format
			.schema;
		expect(schema).toMatchObject({
			type: 'object',
			additionalProperties: false,
			required: ['status', 'query', 'explanation']
		});
		expect(body.messages).toEqual([
			{ role: 'user', content: 'Interface language: it\nPhrase: elfi verdi' }
		]);
		// Haiku 5.5 has no server-side fallback
		expect(body.fallbacks).toBeUndefined();
	});

	it('asks for the server-side fallback with Opus and Sonnet', async () => {
		for (const model of ['claude-opus-5-5', 'claude-sonnet-5-5']) {
			const { calls, fetchImpl } = fakeFetch(() => json(message(okText, { model })));
			await createClaudeTranslator(config(model), { fetch: fetchImpl }).translate('elves', 'en');
			expect(calls[0].body.fallbacks, model).toBe('default');
			expect(calls[0].headers.get('anthropic-beta'), model).toContain(
				'server-side-fallback-2026-07-01'
			);
		}
	});

	it('reads an unsupported phrase', async () => {
		const text = JSON.stringify({
			status: 'unsupported',
			query: '',
			explanation: 'È un giudizio, non una ricerca.'
		});
		const { fetchImpl } = fakeFetch(() => json(message(text)));
		const result = await createClaudeTranslator(config(), { fetch: fetchImpl }).translate(
			'le carte più forti',
			'it'
		);
		expect(result.translation).toEqual({
			status: 'unsupported',
			query: '',
			explanation: 'È un giudizio, non una ricerca.'
		});
	});

	it('gives no translation for a refusal or a malformed answer', async () => {
		for (const response of [
			message('', { stop_reason: 'refusal', content: [] }),
			message('not json'),
			message(JSON.stringify({ status: 'maybe', query: 'x', explanation: '' })),
			message(JSON.stringify({ status: 'ok', query: 3, explanation: 'x' }))
		]) {
			const { fetchImpl } = fakeFetch(() => json(response));
			const result = await createClaudeTranslator(config(), { fetch: fetchImpl }).translate(
				'x',
				'en'
			);
			expect(result.translation).toBeNull();
		}
	});

	it('retries with a fresh request that carries the rejected query and the parser error', async () => {
		const { calls, fetchImpl } = fakeFetch(() => json(message(okText)));
		await createClaudeTranslator(config(), { fetch: fetchImpl }).translate('elfi verdi', 'it', {
			query: 't:elf c:gg',
			error: 'Unknown color "gg"'
		});
		expect(calls[0].body.messages).toEqual([
			{
				role: 'user',
				content:
					'Interface language: it\nPhrase: elfi verdi\n\n' +
					'Your previous query was rejected by the parser.\nQuery: t:elf c:gg\nError: Unknown color "gg"\n' +
					'Answer again with a corrected query, or "unsupported".'
			}
		]);
	});

	it('throws on HTTP errors without leaking the key', async () => {
		const { fetchImpl } = fakeFetch(() =>
			json({ type: 'error', error: { type: 'api_error', message: 'boom' } }, 500)
		);
		const error = await createClaudeTranslator(config(), { fetch: fetchImpl, maxRetries: 0 })
			.translate('x', 'en')
			.catch((e: unknown) => e);
		expect(error).toBeInstanceOf(Error);
		expect(String(error)).not.toContain(KEY);
	});
});
