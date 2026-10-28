/**
 * Phrase → query with Claude (spec fase 3 §4): one request with the cached system prompt and a
 * fixed JSON schema. The retry after a parser error is a fresh single-turn request that carries the
 * rejected query and the error: replaying an assistant turn without its thinking blocks would edit
 * the history, which these models reject.
 */
import Anthropic from '@anthropic-ai/sdk';
import type { NlConfig, Usage } from './config.ts';
import { buildSystemPrompt } from './prompt.ts';

export type TranslationStatus = 'ok' | 'unsupported';

export interface Translation {
	status: TranslationStatus;
	/** Empty when unsupported. */
	query: string;
	/** One sentence in the interface language. */
	explanation: string;
}

export interface TranslatorCall {
	/** null when Claude refused or the answer did not match the schema. */
	translation: Translation | null;
	usage: Usage;
	model: string;
	latencyMs: number;
}

export interface Translator {
	/** `previous`: the query the parser rejected and its error, for the second attempt. */
	translate(
		text: string,
		locale: 'it' | 'en',
		previous?: { query: string; error: string }
	): Promise<TranslatorCall>;
}

const SCHEMA = {
	type: 'object',
	properties: {
		status: { type: 'string', enum: ['ok', 'unsupported'] },
		query: { type: 'string' },
		explanation: { type: 'string' }
	},
	required: ['status', 'query', 'explanation'],
	additionalProperties: false
};

/** Models with the server-side fallback on refusals (Haiku 5.5 has none). */
const WITH_FALLBACK = new Set(['claude-opus-5-5', 'claude-sonnet-5-5']);
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

function userMessage(
	text: string,
	locale: 'it' | 'en',
	previous?: { query: string; error: string }
): string {
	const base = `Interface language: ${locale}\nPhrase: ${text}`;
	if (!previous) return base;
	return (
		`${base}\n\nYour previous query was rejected by the parser.\n` +
		`Query: ${previous.query}\nError: ${previous.error}\n` +
		'Answer again with a corrected query, or "unsupported".'
	);
}

function readTranslation(raw: string): Translation | null {
	let value: unknown;
	try {
		value = JSON.parse(raw);
	} catch {
		return null;
	}
	if (typeof value !== 'object' || value === null) return null;
	const { status, query, explanation } = value as Record<string, unknown>;
	if (status !== 'ok' && status !== 'unsupported') return null;
	if (typeof query !== 'string' || typeof explanation !== 'string') return null;
	if (status === 'ok' && query.trim() === '') return null;
	return { status, query: status === 'ok' ? query.trim() : '', explanation: explanation.trim() };
}

export function createClaudeTranslator(
	config: NlConfig,
	opts: { fetch?: typeof fetch; timeoutMs?: number; maxRetries?: number } = {}
): Translator {
	const client = new Anthropic({
		apiKey: config.apiKey,
		fetch: opts.fetch,
		timeout: opts.timeoutMs ?? 20_000,
		maxRetries: opts.maxRetries ?? 1
	});
	const prompt = buildSystemPrompt();
	const fallback = WITH_FALLBACK.has(config.model);

	return {
		async translate(text, locale, previous) {
			const started = performance.now();
			const response = await client.beta.messages.create({
				model: config.model,
				max_tokens: 1024,
				system: [{ type: 'text', text: prompt.text, cache_control: { type: 'ephemeral' } }],
				messages: [{ role: 'user', content: userMessage(text, locale, previous) }],
				output_config: { effort: config.effort, format: { type: 'json_schema', schema: SCHEMA } },
				...(fallback ? { betas: [FALLBACK_BETA], fallbacks: 'default' as const } : {})
			});
			const textBlock = response.content.find((block) => block.type === 'text');
			const translation =
				response.stop_reason === 'refusal' || !textBlock || textBlock.type !== 'text'
					? null
					: readTranslation(textBlock.text);
			return {
				translation,
				usage: {
					input_tokens: response.usage.input_tokens,
					output_tokens: response.usage.output_tokens,
					cache_read_input_tokens: response.usage.cache_read_input_tokens,
					cache_creation_input_tokens: response.usage.cache_creation_input_tokens
				},
				model: response.model,
				latencyMs: Math.round(performance.now() - started)
			};
		}
	};
}
