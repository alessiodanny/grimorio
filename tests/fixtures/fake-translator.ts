/**
 * A Translator with no network, for the natural-language tests and the e2e setup: answers from a
 * table of normalized phrases, counts the calls, reports zero tokens on a real model id (so the cost
 * code still runs). Unknown phrases are unsupported.
 */
import { normalizePhrase } from '../../src/lib/server/nl/normalize.ts';
import type { Translation, Translator } from '../../src/lib/server/nl/translator.ts';

export const FAKE_TRANSLATIONS: Readonly<Record<string, Translation>> = {
	'creature rosse economiche': {
		status: 'ok',
		query: 't:creature c:r mv<=2',
		explanation: 'Creature rosse con valore di mana fino a 2.'
	},
	'red dragons': { status: 'ok', query: 't:dragon c:r', explanation: 'Red dragons.' },
	'le carte più forti': {
		status: 'unsupported',
		query: '',
		explanation: 'È un giudizio sulla forza delle carte, non una ricerca.'
	},
	// an unknown key: the parser rejects it, a retry can fix it (see `opts.retry`)
	'elfi rotti': { status: 'ok', query: 't:elf pwr>3', explanation: 'Elfi.' }
};

export interface FakeTranslator extends Translator {
	calls: { text: string; locale: string; previous?: { query: string; error: string } }[];
}

export function createFakeTranslator(
	table: Record<string, Translation> = FAKE_TRANSLATIONS,
	opts: { fail?: boolean; retry?: Record<string, Translation> } = {}
): FakeTranslator {
	const calls: FakeTranslator['calls'] = [];
	return {
		calls,
		async translate(text, locale, previous) {
			calls.push({ text, locale, previous });
			if (opts.fail) throw new Error('Claude is down (fake)');
			const key = normalizePhrase(text);
			const translation = (previous && opts.retry?.[key]) ||
				table[key] || { status: 'unsupported', query: '', explanation: 'Not a search (fake).' };
			return {
				translation,
				usage: { input_tokens: 0, output_tokens: 0 },
				model: 'claude-haiku-5-5',
				latencyMs: 1
			};
		}
	};
}
