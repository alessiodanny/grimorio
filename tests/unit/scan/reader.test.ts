import { describe, expect, it } from 'vitest';
import type { ScanConfig } from '../../../src/lib/server/scan/config.ts';
import { buildScanPrompt } from '../../../src/lib/server/scan/prompt.ts';
import { createClaudeReader, parseReading } from '../../../src/lib/server/scan/reader.ts';

const config: ScanConfig = {
	apiKey: 'sk-ant-secret',
	model: 'claude-haiku-5-5',
	effort: 'low',
	dailyBudgetUsd: 1
};
const full = {
	readable: true,
	name: 'Sol Ring',
	set: 'FDC',
	number: '286',
	lang: 'en',
	foil: false
};

describe('parseReading', () => {
	it('reads a complete answer', () => {
		expect(parseReading(JSON.stringify(full))).toEqual({
			name: 'Sol Ring',
			set: 'fdc',
			number: '286',
			lang: 'en',
			foil: false
		});
	});

	it('gives null for invalid JSON, wrong fields and unreadable cards', () => {
		expect(parseReading('{')).toBeNull();
		expect(parseReading(JSON.stringify({ ...full, readable: false }))).toBeNull();
		expect(parseReading(JSON.stringify({ ...full, foil: 'yes' }))).toBeNull();
		const { name: _name, ...noName } = full;
		void _name;
		expect(parseReading(JSON.stringify(noName))).toBeNull();
		expect(parseReading('[]')).toBeNull();
	});

	it('turns empty strings into null', () => {
		expect(parseReading(JSON.stringify({ ...full, set: '', number: '', lang: '' }))).toEqual({
			name: 'Sol Ring',
			set: null,
			number: null,
			lang: null,
			foil: false
		});
	});

	it('drops a language that is not a Scryfall code', () => {
		for (const lang of ['italian', 'zh-hans', 'pt-br', 'jp', 'IT!'])
			expect(parseReading(JSON.stringify({ ...full, lang }))?.lang, lang).toBeNull();
		expect(parseReading(JSON.stringify({ ...full, lang: 'IT' }))?.lang).toBe('it');
		expect(parseReading(JSON.stringify({ ...full, lang: 'zhs' }))?.lang).toBe('zhs');
	});

	it('keeps the number before the slash', () => {
		expect(parseReading(JSON.stringify({ ...full, number: ' 0163/280 ' }))?.number).toBe('0163');
	});

	it('gives null with neither a name nor set and number', () => {
		expect(parseReading(JSON.stringify({ ...full, name: '', number: '' }))).toBeNull();
		expect(parseReading(JSON.stringify({ ...full, name: '' }))).toEqual({
			name: null,
			set: 'fdc',
			number: '286',
			lang: 'en',
			foil: false
		});
	});
});

describe('buildScanPrompt', () => {
	it('has a short stable version', () => {
		const prompt = buildScanPrompt();
		expect(prompt.version).toMatch(/^[0-9a-f]{12}$/);
		expect(buildScanPrompt().version).toBe(prompt.version);
		expect(prompt.text).toMatch(/do not guess/i);
	});
});

const usage = { input_tokens: 1800, output_tokens: 40 };
function fakeFetch(answer: Record<string, unknown>) {
	const bodies: Record<string, unknown>[] = [];
	const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
		bodies.push(JSON.parse(String(init?.body ?? '{}')));
		return new Response(
			JSON.stringify({
				id: 'msg_1',
				type: 'message',
				role: 'assistant',
				model: 'claude-haiku-5-5',
				content: [{ type: 'text', text: JSON.stringify(full) }],
				stop_reason: 'end_turn',
				stop_sequence: null,
				usage,
				...answer
			}),
			{ status: 200, headers: { 'content-type': 'application/json' } }
		);
	}) as typeof fetch;
	return { bodies, fetchImpl };
}

describe('createClaudeReader', () => {
	const photo = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

	it('sends the photo as a base64 image with the schema', async () => {
		const { bodies, fetchImpl } = fakeFetch({});
		const call = await createClaudeReader(config, { fetch: fetchImpl }).read(photo);
		expect(call.reading?.name).toBe('Sol Ring');
		expect(call.usage).toMatchObject(usage);
		expect(call.model).toBe('claude-haiku-5-5');
		const body = bodies[0] as {
			model: string;
			system: string;
			messages: { content: { type: string; source?: { data: string; media_type: string } }[] }[];
			output_config: { format: { schema: { required: string[] } } };
		};
		expect(body.model).toBe('claude-haiku-5-5');
		expect(body.system).toBe(buildScanPrompt().text);
		const image = body.messages[0].content.find((b) => b.type === 'image');
		expect(image?.source).toMatchObject({
			media_type: 'image/jpeg',
			data: Buffer.from(photo).toString('base64')
		});
		expect(
			(body.output_config.format.schema as unknown as { properties: { lang: { enum: string[] } } })
				.properties.lang.enum
		).toEqual(expect.arrayContaining(['', 'en', 'it', 'ja', 'zhs']));
		expect(body.output_config.format.schema.required).toEqual([
			'readable',
			'name',
			'set',
			'number',
			'lang',
			'foil'
		]);
	});

	it('gives no reading on a refusal', async () => {
		const { fetchImpl } = fakeFetch({ stop_reason: 'refusal' });
		expect((await createClaudeReader(config, { fetch: fetchImpl }).read(photo)).reading).toBeNull();
	});
});
