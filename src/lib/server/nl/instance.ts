/**
 * The natural-language service of the running app, created on first use from the environment;
 * null when the mode is off (no `ANTHROPIC_API_KEY` or `NL_MODEL`).
 */
import {
	ANTHROPIC_API_KEY,
	NL_DAILY_BUDGET_USD,
	NL_EFFORT,
	NL_MODEL,
	NL_RATE_LIMIT_PER_HOUR,
	TAPPED_FAKE_TRANSLATOR
} from '$app/env/private';
import { db } from '../db/index.ts';
import { getIndex } from '../index/holder.ts';
import { createRateLimiter } from '../rate-limit.ts';
import { nlConfig } from './config.ts';
import { createNlService } from './service.ts';
import { chooseTranslator } from './translator-choice.ts';

const HOUR_MS = 3_600_000;

let service: ReturnType<typeof createNlService> | null | undefined;

export function nlService(): ReturnType<typeof createNlService> | null {
	if (service !== undefined) return service;
	const config = nlConfig({
		ANTHROPIC_API_KEY,
		NL_MODEL,
		NL_EFFORT,
		NL_RATE_LIMIT_PER_HOUR,
		NL_DAILY_BUDGET_USD
	});
	if (!config) return (service = null);
	const limiter = createRateLimiter({ limit: config.perHour, windowMs: HOUR_MS });
	// IPs leave memory once their hour is over, even without traffic (see /privacy)
	setInterval(() => limiter.sweep(Date.now()), 10 * 60_000).unref();
	service = createNlService({
		db,
		config,
		translator: chooseTranslator(config, TAPPED_FAKE_TRANSLATOR),
		limiter,
		index: getIndex
	});
	return service;
}

/** Whether the mode is on, for the pages (the toggle is shown only then). */
export const nlEnabled = (): boolean => nlService() !== null;
