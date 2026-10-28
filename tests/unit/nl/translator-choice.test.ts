import { describe, expect, it } from 'vitest';
import type { NlConfig } from '../../../src/lib/server/nl/config.ts';
import { chooseTranslator } from '../../../src/lib/server/nl/translator-choice.ts';

const config: NlConfig = {
	apiKey: 'sk-test',
	model: 'claude-haiku-5-5',
	effort: 'low',
	perHour: 10,
	dailyBudgetUsd: 1
};

describe('chooseTranslator', () => {
	it('uses the fake translator only with TAPPED_FAKE_TRANSLATOR=1', () => {
		expect(chooseTranslator(config, '1')).toHaveProperty('calls');
		for (const flag of [undefined, '', '0', 'true', 'yes', ' 1']) {
			expect(chooseTranslator(config, flag), String(flag)).not.toHaveProperty('calls');
		}
	});
});
