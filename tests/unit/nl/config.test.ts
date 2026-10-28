import { describe, expect, it } from 'vitest';
import { costUsd, nlConfig } from '../../../src/lib/server/nl/config.ts';

const base = { ANTHROPIC_API_KEY: 'sk-test', NL_MODEL: 'claude-haiku-5-5' };

describe('nlConfig', () => {
	it('is off without the API key, and uses Haiku 5.5 when no model is given', () => {
		expect(nlConfig({})).toBeNull();
		expect(nlConfig({ NL_MODEL: 'claude-haiku-5-5' })).toBeNull();
		expect(nlConfig({ ANTHROPIC_API_KEY: '  ', NL_MODEL: 'claude-haiku-5-5' })).toBeNull();
		expect(nlConfig({ ANTHROPIC_API_KEY: 'sk-test' })?.model).toBe('claude-haiku-5-5');
	});

	it('uses the cautious defaults', () => {
		expect(nlConfig(base)).toEqual({
			apiKey: 'sk-test',
			model: 'claude-haiku-5-5',
			effort: 'low',
			perHour: 10,
			dailyBudgetUsd: 1
		});
	});

	it('reads the overrides and falls back to the defaults on invalid values', () => {
		expect(
			nlConfig({
				...base,
				NL_EFFORT: 'medium',
				NL_RATE_LIMIT_PER_HOUR: '25',
				NL_DAILY_BUDGET_USD: '2.5'
			})
		).toMatchObject({ effort: 'medium', perHour: 25, dailyBudgetUsd: 2.5 });
		expect(
			nlConfig({
				...base,
				NL_EFFORT: 'max',
				NL_RATE_LIMIT_PER_HOUR: '-3',
				NL_DAILY_BUDGET_USD: 'x'
			})
		).toMatchObject({ effort: 'low', perHour: 10, dailyBudgetUsd: 1 });
	});

	it('stays off, with an error in the log, for a model without a known price', () => {
		const errors: unknown[] = [];
		const log = (...args: unknown[]) => errors.push(args.join(' '));
		expect(nlConfig({ ...base, NL_MODEL: 'claude-unknown' }, log)).toBeNull();
		expect(String(errors[0])).toMatch(/claude-unknown/);
	});
});

describe('costUsd', () => {
	it('prices input, output and cache tokens per model', () => {
		const usage = {
			input_tokens: 1_000_000,
			output_tokens: 1_000_000,
			cache_read_input_tokens: 1_000_000,
			cache_creation_input_tokens: 1_000_000
		};
		// input + output + cache read + cache write (1.25 × input)
		expect(costUsd('claude-opus-5-5', usage)).toBeCloseTo(4 + 20 + 0.2 + 5, 6);
		expect(costUsd('claude-sonnet-5-5', usage)).toBeCloseTo(2 + 10 + 0.2 + 2.5, 6);
		expect(costUsd('claude-haiku-5-5', usage)).toBeCloseTo(0.1 + 0.5 + 0.01 + 0.125, 6);
	});

	it('treats missing cache counts as zero', () => {
		expect(costUsd('claude-haiku-5-5', { input_tokens: 2000, output_tokens: 300 })).toBeCloseTo(
			(2000 * 0.1 + 300 * 0.5) / 1e6,
			9
		);
		expect(
			costUsd('claude-haiku-5-5', {
				input_tokens: 0,
				output_tokens: 0,
				cache_read_input_tokens: null,
				cache_creation_input_tokens: null
			})
		).toBe(0);
	});

	it('refuses an unknown model', () => {
		expect(() => costUsd('gpt-x', { input_tokens: 1, output_tokens: 1 })).toThrow(/gpt-x/);
	});
});
