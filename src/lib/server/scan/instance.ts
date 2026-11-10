/**
 * The card scan of the running app, created on first use from the environment; null when it is off
 * (no `ANTHROPIC_API_KEY`, or a model without a known price).
 */
import {
	ANTHROPIC_API_KEY,
	SCAN_DAILY_BUDGET_USD,
	SCAN_EFFORT,
	SCAN_MODEL,
	TAPPED_FAKE_TRANSLATOR
} from '$app/env/private';
import { db } from '../db/index.ts';
import { getIndex } from '../index/holder.ts';
import { scanConfig } from './config.ts';
import { chooseReader } from './reader-choice.ts';
import { createScanService } from './service.ts';

let service: ReturnType<typeof createScanService> | null | undefined;

export function scanService(): ReturnType<typeof createScanService> | null {
	if (service !== undefined) return service;
	const config = scanConfig({ ANTHROPIC_API_KEY, SCAN_MODEL, SCAN_EFFORT, SCAN_DAILY_BUDGET_USD });
	if (!config) return (service = null);
	service = createScanService({
		db,
		config,
		reader: chooseReader(config, TAPPED_FAKE_TRANSLATOR),
		index: getIndex
	});
	return service;
}

/** Whether the scan is on, for the page. */
export const scanEnabled = (): boolean => scanService() !== null;
