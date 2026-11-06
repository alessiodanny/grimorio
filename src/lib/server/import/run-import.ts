import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { and, desc, eq } from 'drizzle-orm';
import type postgres from 'postgres';
import { importRuns } from '../db/schema.ts';
import type { Db } from '../db/client.ts';
import type { BulkMeta, ScryfallSource } from '../scryfall/client.ts';
import { ensureMonthPartitions } from './partitions.ts';
import {
	createStaging,
	dropStaging,
	loadOracleCards,
	loadPrintings,
	loadRulings,
	loadSets,
	swapStaging
} from './staging.ts';
import { recordFirstSeen } from './first-seen.ts';

export type ImportStatus = 'succeeded' | 'failed' | 'skipped';
export interface ImportResult {
	status: ImportStatus;
	counts?: Record<string, number>;
	error?: string;
}

export interface ImportDeps {
	db: Db;
	sql: postgres.Sql;
	source: ScryfallSource;
	/** Parent directory for the downloaded bulk files; a private subdirectory is created and removed. */
	tmpDir: string;
	/** Current UTC date, YYYY-MM-DD: the date of the price snapshots. */
	today: string;
	/** Pinged (GET) after a succeeded or skipped run. */
	healthcheckUrl?: string;
	fetchImpl?: typeof fetch;
	/** First download retry delay; doubles on each retry. Default 2000 ms. */
	retryBaseMs?: number;
}

const BULK_TYPES = ['oracle_cards', 'all_cards', 'rulings'] as const;
const DOWNLOAD_ATTEMPTS = 3;
const HEALTHCHECK_TIMEOUT_MS = 10_000;
/** Session-level advisory lock key: one import at a time (staging tables have fixed names). */
const IMPORT_LOCK_KEY = 7_364_201;
export const ALREADY_RUNNING = 'Import già in corso';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Up to 3 attempts, exponential backoff, deleting the partial file between attempts. */
async function downloadWithRetries(
	source: ScryfallSource,
	uri: string,
	dest: string,
	retryBaseMs: number
): Promise<void> {
	for (let attempt = 1; ; attempt++) {
		try {
			await source.download(uri, dest);
			return;
		} catch (err) {
			await rm(dest, { force: true });
			if (attempt >= DOWNLOAD_ATTEMPTS) throw err;
			await sleep(retryBaseMs * 2 ** (attempt - 1));
		}
	}
}

/** `updated_at` of the three bulk files, keyed by type. */
function bulkUpdatedAt(meta: BulkMeta[]): Record<string, string> {
	const out: Record<string, string> = {};
	for (const type of BULK_TYPES) {
		const entry = meta.find((m) => m.type === type);
		if (!entry) throw new Error(`Scryfall bulk-data has no "${type}" entry`);
		out[type] = entry.updated_at;
	}
	return out;
}

async function isUpToDate(db: Db, updatedAt: Record<string, string>): Promise<boolean> {
	const [last] = await db
		.select({ bulkUpdatedAt: importRuns.bulkUpdatedAt })
		.from(importRuns)
		// solo gli import Scryfall: anche il job dei prezzi scrive in import_runs
		.where(and(eq(importRuns.kind, 'scryfall'), eq(importRuns.status, 'succeeded')))
		.orderBy(desc(importRuns.id))
		.limit(1);
	return !!last?.bulkUpdatedAt && BULK_TYPES.every((t) => last.bulkUpdatedAt?.[t] === updatedAt[t]);
}

/** GET with a timeout; a failed ping is only logged. */
export async function ping(url: string, fetchImpl: typeof fetch): Promise<void> {
	try {
		const res = await fetchImpl(url, { signal: AbortSignal.timeout(HEALTHCHECK_TIMEOUT_MS) });
		void res.body?.cancel();
	} catch (err) {
		console.error(`Healthcheck ping failed: ${messageOf(err)}`);
	}
}

/** The daily import: bulk files -> staging -> sanity check -> atomic swap (spec §4.2-4.3). */
export async function runImport(deps: ImportDeps): Promise<ImportResult> {
	const { db, sql } = deps;
	// The advisory lock is per session, so it lives on a connection reserved for the whole run.
	const reserved = await sql.reserve();
	try {
		const [{ locked }] = await reserved<{ locked: boolean }[]>`
			SELECT pg_try_advisory_lock(${IMPORT_LOCK_KEY}) AS locked`;
		if (!locked) {
			const error = ALREADY_RUNNING;
			await db.insert(importRuns).values({ status: 'failed', finishedAt: new Date(), error });
			return { status: 'failed', error };
		}
		try {
			return await runLocked(deps);
		} finally {
			await reserved`SELECT pg_advisory_unlock(${IMPORT_LOCK_KEY})`;
		}
	} finally {
		reserved.release();
	}
}

async function runLocked(deps: ImportDeps): Promise<ImportResult> {
	const { db, sql, source, today } = deps;
	const [run] = await db.insert(importRuns).values({ status: 'running' }).returning();
	let dir: string | undefined;
	let result: ImportResult;

	try {
		const meta = await source.getBulkMeta();
		const updatedAt = bulkUpdatedAt(meta);
		if (await isUpToDate(db, updatedAt)) {
			result = { status: 'skipped' };
			await db
				.update(importRuns)
				.set({ status: 'skipped', finishedAt: new Date(), bulkUpdatedAt: updatedAt })
				.where(eq(importRuns.id, run.id));
		} else {
			dir = await mkdtemp(join(deps.tmpDir, 'tapped-import-'));
			const paths: Record<string, string> = {};
			for (const type of BULK_TYPES) {
				const uri = meta.find((m) => m.type === type)!.download_uri;
				paths[type] = join(dir, `${type}.json`);
				await downloadWithRetries(source, uri, paths[type], deps.retryBaseMs ?? 2000);
			}

			await createStaging(sql);
			await loadOracleCards(sql, paths.oracle_cards);
			await loadPrintings(sql, paths.all_cards, today);
			await loadRulings(sql, paths.rulings);
			await loadSets(sql, await source.getSets());

			await ensureMonthPartitions(sql, today);
			const counts = await swapStaging(sql); // sanity check runs inside its transaction
			// fase 10 §9: the day each card shows up, for the new cards of the saved searches
			await recordFirstSeen(sql, today);

			result = { status: 'succeeded', counts };
			await db
				.update(importRuns)
				.set({ status: 'succeeded', finishedAt: new Date(), bulkUpdatedAt: updatedAt, counts })
				.where(eq(importRuns.id, run.id));
		}
	} catch (err) {
		const error = messageOf(err);
		result = { status: 'failed', error };
		await db
			.update(importRuns)
			.set({ status: 'failed', finishedAt: new Date(), error })
			.where(eq(importRuns.id, run.id));
	} finally {
		await dropStaging(sql).catch((err) =>
			console.error(`Could not drop staging tables: ${messageOf(err)}`)
		);
		if (dir) await rm(dir, { recursive: true, force: true });
	}

	if (deps.healthcheckUrl && result.status !== 'failed') {
		await ping(deps.healthcheckUrl, deps.fetchImpl ?? fetch);
	}
	return result;
}
