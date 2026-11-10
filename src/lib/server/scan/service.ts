/**
 * The card scan (spec fase 10 parte H §2, §4): off → index loading → daily budget → the person's
 * photo of the day reserved (300) → Claude reads → the index decides → one log row. The photo is never
 * stored or logged; the log has no user.
 */
import { gte, sql } from 'drizzle-orm';
import { SCAN_LIMITS } from '#lib/scan/limits.ts';
import type { ScanResult } from '#lib/scan/types.ts';
import type { Db } from '../db/client.ts';
import { scanRequests, type ScanStatus } from '../db/schema.ts';
import type { SearchIndex } from '../index/build.ts';
import { costUsd } from '../nl/config.ts';
import type { ScanConfig } from './config.ts';
import { matchReading } from './match.ts';
import { buildScanPrompt } from './prompt.ts';
import type { ReaderCall, ScanReader } from './reader.ts';

export type ScanOutcome =
	ScanResult | { status: 'disabled' | 'loading' | 'budget' | 'limited' | 'error' };

export interface ScanDeps {
	db: Db;
	config: ScanConfig | null;
	reader: ScanReader | null;
	index: () => SearchIndex | null;
	now?: () => Date;
}

const startOfUtcDay = (at: Date) =>
	new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));

export function createScanService(deps: ScanDeps) {
	const { db, config, reader, index } = deps;
	const now = deps.now ?? (() => new Date());
	const prompt = buildScanPrompt();

	async function spentToday(at: Date): Promise<number> {
		const [{ total }] = await db
			.select({ total: sql<string>`coalesce(sum(${scanRequests.costUsd}), 0)` })
			.from(scanRequests)
			.where(gte(scanRequests.createdAt, startOfUtcDay(at)));
		return Number(total);
	}

	/** One more photo for today, unless the person already has 300: a single statement, safe in parallel. */
	async function reserve(userId: string, day: string): Promise<boolean> {
		const rows = await db.execute(sql`
			INSERT INTO scan_usage (user_id, day, count) VALUES (${userId}, ${day}, 1)
			ON CONFLICT (user_id, day) DO UPDATE SET count = scan_usage.count + 1
			WHERE scan_usage.count < ${SCAN_LIMITS.perUserDay}
			RETURNING count`);
		return rows.length > 0;
	}

	async function log(at: Date, status: ScanStatus, call: ReaderCall | null, matchMs = 0) {
		await db.insert(scanRequests).values({
			createdAt: at,
			status,
			model: call?.model ?? config!.model,
			promptVersion: prompt.version,
			inputTokens: call?.usage.input_tokens ?? 0,
			outputTokens: call?.usage.output_tokens ?? 0,
			costUsd: call ? costUsd(call.model, call.usage) : 0,
			latencyMs: call?.latencyMs ?? 0,
			matchMs
		});
	}

	return {
		async scan(userId: string, photo: Uint8Array): Promise<ScanOutcome> {
			if (!config || !reader) return { status: 'disabled' };
			const current = index();
			if (!current) return { status: 'loading' };
			const at = now();
			if ((await spentToday(at)) >= config.dailyBudgetUsd) return { status: 'budget' };
			if (!(await reserve(userId, at.toISOString().slice(0, 10)))) return { status: 'limited' };

			let call: ReaderCall;
			try {
				call = await reader.read(photo);
			} catch (err) {
				// the message only: an upstream error could quote the request, and the photo is in it
				const message = err instanceof Error ? err.message : String(err);
				console.error(
					`[scan] read failed: ${message.slice(0, 200).replace(/[A-Za-z0-9+/=]{60,}/g, '…')}`
				);
				await log(at, 'error', null);
				return { status: 'error' };
			}
			const started = performance.now();
			const result = matchReading(current, call.reading);
			await log(at, result.status, call, Math.round(performance.now() - started));
			return result;
		}
	};
}
