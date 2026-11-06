import { describe, expect, it, vi } from 'vitest';
import { scanConfig } from '../../../src/lib/server/scan/config.ts';

describe('scanConfig', () => {
	it('is off without a key', () => {
		expect(scanConfig({}, vi.fn())).toBeNull();
	});

	it('defaults to Haiku 5.5, low effort and 1 $ a day', () => {
		expect(scanConfig({ ANTHROPIC_API_KEY: 'k' }, vi.fn())).toEqual({
			apiKey: 'k',
			model: 'claude-haiku-5-5',
			effort: 'low',
			dailyBudgetUsd: 1
		});
	});

	it('stays off with a model without a known price', () => {
		const log = vi.fn();
		expect(scanConfig({ ANTHROPIC_API_KEY: 'k', SCAN_MODEL: 'gpt-4' }, log)).toBeNull();
		expect(log).toHaveBeenCalledOnce();
	});

	it('falls back on wrong values', () => {
		const log = vi.fn();
		const config = scanConfig(
			{ ANTHROPIC_API_KEY: 'k', SCAN_DAILY_BUDGET_USD: 'abc', SCAN_EFFORT: 'max' },
			log
		);
		expect(config).toMatchObject({ dailyBudgetUsd: 1, effort: 'low' });
		expect(log).toHaveBeenCalledTimes(2);
	});

	it('takes a model, an effort and a budget', () => {
		expect(
			scanConfig(
				{
					ANTHROPIC_API_KEY: 'k',
					SCAN_MODEL: 'claude-sonnet-5-5',
					SCAN_EFFORT: 'medium',
					SCAN_DAILY_BUDGET_USD: '2.5'
				},
				vi.fn()
			)
		).toEqual({ apiKey: 'k', model: 'claude-sonnet-5-5', effort: 'medium', dailyBudgetUsd: 2.5 });
	});
});
