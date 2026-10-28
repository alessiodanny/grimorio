/**
 * Which translator the app uses: Claude, or the fake one when `TAPPED_FAKE_TRANSLATOR=1` (e2e tests
 * only; deploy/ never sets it, and a test checks that nothing else selects it).
 */
import type { NlConfig } from './config.ts';
import { createFakeTranslator } from './fake-translator.ts';
import { createClaudeTranslator, type Translator } from './translator.ts';

export function chooseTranslator(config: NlConfig, fakeFlag: string | undefined): Translator {
	return fakeFlag === '1' ? createFakeTranslator() : createClaudeTranslator(config);
}
