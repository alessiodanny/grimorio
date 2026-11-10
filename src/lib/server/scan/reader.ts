/**
 * Photo → reading with Claude (spec fase 10 parte H §2): one request with the fixed instruction, the
 * photo as a base64 image and a fixed JSON schema. The photo is never logged.
 */
import Anthropic from '@anthropic-ai/sdk';
import type { Reading } from '#lib/scan/types.ts';
import type { Usage } from '../nl/config.ts';
import type { ScanConfig } from './config.ts';
import { buildScanPrompt } from './prompt.ts';

export interface ReaderCall {
	/** null when the card is unreadable, Claude refused or the answer did not match the schema. */
	reading: Reading | null;
	usage: Usage;
	model: string;
	latencyMs: number;
}

export interface ScanReader {
	read(photo: Uint8Array): Promise<ReaderCall>;
}

/** Scryfall's language codes: anything else the model answers is dropped, never stored. */
const LANGS = [
	'en',
	'es',
	'fr',
	'de',
	'it',
	'pt',
	'ja',
	'ko',
	'ru',
	'zhs',
	'zht',
	'he',
	'la',
	'grc',
	'ar',
	'sa',
	'ph',
	'qya'
];

const SCHEMA = {
	type: 'object',
	properties: {
		readable: { type: 'boolean' },
		name: { type: 'string' },
		set: { type: 'string' },
		number: { type: 'string' },
		lang: { type: 'string', enum: ['', ...LANGS] },
		foil: { type: 'boolean' }
	},
	required: ['readable', 'name', 'set', 'number', 'lang', 'foil'],
	additionalProperties: false
};

const text = (value: string) => value.trim() || null;

export function parseReading(raw: string): Reading | null {
	let value: unknown;
	try {
		value = JSON.parse(raw);
	} catch {
		return null;
	}
	if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
	const { readable, name, set, number, lang, foil } = value as Record<string, unknown>;
	if (typeof readable !== 'boolean' || typeof foil !== 'boolean') return null;
	if ([name, set, number, lang].some((field) => typeof field !== 'string')) return null;
	if (!readable) return null;
	const reading: Reading = {
		name: text(name as string),
		set: text(set as string)?.toLowerCase() ?? null,
		number: text((number as string).split('/')[0].replace(/\s+/g, '')),
		lang: LANGS.find((code) => code === (lang as string).trim().toLowerCase()) ?? null,
		foil
	};
	if (!reading.name && !(reading.set && reading.number)) return null;
	return reading;
}

export function createClaudeReader(
	config: ScanConfig,
	opts: { fetch?: typeof fetch; timeoutMs?: number; maxRetries?: number } = {}
): ScanReader {
	const client = new Anthropic({
		apiKey: config.apiKey,
		fetch: opts.fetch,
		timeout: opts.timeoutMs ?? 15_000,
		maxRetries: opts.maxRetries ?? 1
	});
	const prompt = buildScanPrompt();

	return {
		async read(photo) {
			const started = performance.now();
			const response = await client.messages.create({
				model: config.model,
				max_tokens: 512,
				system: prompt.text,
				messages: [
					{
						role: 'user',
						content: [
							{
								type: 'image',
								source: {
									type: 'base64',
									media_type: 'image/jpeg',
									data: Buffer.from(photo).toString('base64')
								}
							},
							{ type: 'text', text: 'Read this card.' }
						]
					}
				],
				output_config: { effort: config.effort, format: { type: 'json_schema', schema: SCHEMA } }
			});
			const block = response.content.find((b) => b.type === 'text');
			const reading =
				response.stop_reason === 'refusal' || !block || block.type !== 'text'
					? null
					: parseReading(block.text);
			return {
				reading,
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
