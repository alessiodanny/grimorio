/**
 * Configuration of the card scan (spec fase 10 parte H §4). Off (null) without `ANTHROPIC_API_KEY`
 * or with a model without a known price; its own daily budget, apart from the natural-language search.
 */
import { knownModel, type NlEffort } from '../nl/config.ts';

export interface ScanConfig {
	apiKey: string;
	model: string;
	effort: NlEffort;
	/** Spend per UTC day; once reached the scan stops until midnight. */
	dailyBudgetUsd: number;
}

const DEFAULTS = { model: 'claude-haiku-5-5', effort: 'low' as NlEffort, dailyBudgetUsd: 1 };
const EFFORTS: readonly NlEffort[] = ['low', 'medium', 'high'];

type Log = (...args: unknown[]) => void;

export function scanConfig(
	env: Record<string, string | undefined>,
	log: Log = console.error
): ScanConfig | null {
	const apiKey = env.ANTHROPIC_API_KEY?.trim();
	if (!apiKey) return null;
	const model = env.SCAN_MODEL?.trim() || DEFAULTS.model;
	if (!knownModel(model)) {
		log(`[scan] SCAN_MODEL="${model}" has no known price: the scan stays off`);
		return null;
	}
	let effort = DEFAULTS.effort;
	const rawEffort = env.SCAN_EFFORT?.trim();
	if (rawEffort) {
		if (EFFORTS.includes(rawEffort as NlEffort)) effort = rawEffort as NlEffort;
		else log(`[scan] SCAN_EFFORT="${rawEffort}" is not one of ${EFFORTS.join(', ')}: using low`);
	}
	let dailyBudgetUsd = DEFAULTS.dailyBudgetUsd;
	const rawBudget = env.SCAN_DAILY_BUDGET_USD?.trim();
	if (rawBudget) {
		const value = Number(rawBudget);
		if (Number.isFinite(value) && value > 0) dailyBudgetUsd = value;
		else log(`[scan] SCAN_DAILY_BUDGET_USD="${rawBudget}" is not a positive number: using 1`);
	}
	return { apiKey, model, effort, dailyBudgetUsd };
}
