/**
 * Configuration and costs of the natural-language search (spec fase 3 §4, §6).
 * Off (null) without `ANTHROPIC_API_KEY`; the defaults are cautious because the owner's Anthropic
 * credit is limited. Default model: Claude Haiku 5.5 at low effort, the cheapest one above the 90%
 * threshold of the eval (plan, Task 12: 79/86 translatable, 12/12 impossible, 2026-10-28).
 */

export type NlEffort = 'low' | 'medium' | 'high';

export interface NlConfig {
	apiKey: string;
	model: string;
	effort: NlEffort;
	/** New translations per IP per hour (cache hits do not count). */
	perHour: number;
	/** Spend per UTC day; once reached the mode is off until midnight. */
	dailyBudgetUsd: number;
}

/**
 * USD per million tokens (Anthropic pricing, 2026-10). Cache writes (5-minute TTL) cost 1.25× the
 * input price. Haiku 5.5 prices hold for prompts up to 100K tokens, far above ours.
 */
const PRICES: Readonly<Record<string, { input: number; output: number; cacheRead: number }>> = {
	'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2 },
	'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.2 },
	'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01 }
};
const CACHE_WRITE_FACTOR = 1.25;

/** Whether `model` has a known price (only those can be configured, here and in the scan). */
export const knownModel = (model: string): boolean => PRICES[model] !== undefined;

const DEFAULTS = {
	model: 'claude-haiku-5-5',
	effort: 'low' as NlEffort,
	perHour: 10,
	dailyBudgetUsd: 1
};
const EFFORTS: readonly NlEffort[] = ['low', 'medium', 'high'];

function positive(raw: string | undefined, fallback: number, name: string, log: Log): number {
	if (raw === undefined || raw.trim() === '') return fallback;
	const value = Number(raw);
	if (Number.isFinite(value) && value > 0) return value;
	log(`[nl] ${name}="${raw}" is not a positive number: using ${fallback}`);
	return fallback;
}

type Log = (...args: unknown[]) => void;

export function nlConfig(
	env: Record<string, string | undefined>,
	log: Log = console.error
): NlConfig | null {
	const apiKey = env.ANTHROPIC_API_KEY?.trim();
	const model = env.NL_MODEL?.trim() || DEFAULTS.model;
	if (!apiKey) return null;
	if (!PRICES[model]) {
		log(`[nl] NL_MODEL="${model}" has no known price: natural-language search stays off`);
		return null;
	}
	const rawEffort = env.NL_EFFORT?.trim();
	let effort = DEFAULTS.effort;
	if (rawEffort) {
		if (EFFORTS.includes(rawEffort as NlEffort)) effort = rawEffort as NlEffort;
		else log(`[nl] NL_EFFORT="${rawEffort}" is not one of ${EFFORTS.join(', ')}: using low`);
	}
	return {
		apiKey,
		model,
		effort,
		perHour: Math.floor(
			positive(env.NL_RATE_LIMIT_PER_HOUR, DEFAULTS.perHour, 'NL_RATE_LIMIT_PER_HOUR', log)
		),
		dailyBudgetUsd: positive(
			env.NL_DAILY_BUDGET_USD,
			DEFAULTS.dailyBudgetUsd,
			'NL_DAILY_BUDGET_USD',
			log
		)
	};
}

/** Token counts as the API reports them in `usage`. */
export interface Usage {
	input_tokens: number;
	output_tokens: number;
	cache_read_input_tokens?: number | null;
	cache_creation_input_tokens?: number | null;
}

/** Cost of one call in USD. */
export function costUsd(model: string, usage: Usage): number {
	const price = PRICES[model];
	if (!price) throw new Error(`No price for model "${model}"`);
	const perToken =
		usage.input_tokens * price.input +
		usage.output_tokens * price.output +
		(usage.cache_read_input_tokens ?? 0) * price.cacheRead +
		(usage.cache_creation_input_tokens ?? 0) * price.input * CACHE_WRITE_FACTOR;
	return perToken / 1_000_000;
}
