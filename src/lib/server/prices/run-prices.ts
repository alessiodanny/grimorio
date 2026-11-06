/**
 * The nightly price job (spec fase 2 §4): Cardmarket and CardTrader, independently. Each source
 * gets its own `import_runs` row; one failing leaves the other (and yesterday's prices) untouched.
 */
import { eq } from 'drizzle-orm';
import type postgres from 'postgres';
import type { Db } from '../db/client.ts';
import { importRuns, type PriceSource } from '../db/schema.ts';
import { ping, type ImportResult } from '../import/run-import.ts';
import type { PriceGuide } from './cardmarket.ts';
import type { CardTraderClient, CtBlueprint } from './cardtrader-client.ts';
import {
	mapToPrintings,
	minimaOf,
	setCnLangKey,
	toCardTraderLang,
	type CtMinimum,
	type PrintingKey
} from './cardtrader.ts';
import { purgeSessions } from '../auth/session.ts';
import { purgeFeedback } from '../feedback/repo.ts';
import { purgeNl } from '../nl/retention.ts';
import { abandonOffers, finishOffers, refreshShipping, startOffers } from './offers-store.ts';
import { compactHistory } from './retention.ts';
import { storeCardmarket, storeCardTrader } from './store.ts';
import { snapshotCollectionValues } from '../collection/value-daily.ts';
import { computeTrends } from './trends.ts';
import { checkSavedSearches } from '../searches/check.ts';
import { checkWishlist } from '../wishlist/check.ts';

/** Session-level advisory lock key: one price job at a time (distinct from the import's). */
const PRICES_LOCK_KEY = 7_364_202;
export const PRICES_ALREADY_RUNNING = 'Job dei prezzi già in corso';
/** CardTrader fails when more expansions than this share cannot be read. */
const MAX_EXPANSION_ERRORS = 0.1;
/**
 * Expansions read at once. CardTrader takes seconds to answer each marketplace request (5.4 s on
 * average on 2026-10-27, ~5,600 requests a night): one at a time the job would last 8 hours. The
 * client still spaces the starts (8 per second), well under the 10 per second of the marketplace.
 */
const CARDTRADER_CONCURRENCY = 6;

export interface PriceSources {
	cardmarket?: () => Promise<PriceGuide>;
	cardtrader?: CardTraderClient;
}

export interface PricesResult {
	cardmarket: ImportResult;
	cardtrader: ImportResult;
}

export interface PricesDeps {
	db: Db;
	sql: postgres.Sql;
	sources: PriceSources;
	today: string;
	healthcheckUrl?: string;
	fetchImpl?: typeof fetch;
	/** Expansions read at once (default 6). */
	cardtraderConcurrency?: number;
	/** Progress messages (the worker logs them): CardTrader expansions read so far. */
	log?: (message: string) => void;
	/** The 30-day trends of the lists (default `computeTrends`; injectable in the tests). */
	trends?: (sql: postgres.Sql) => Promise<{ rows: number; date: string | null }>;
	/** The nightly value of every collection (default `snapshotCollectionValues`; injectable in the tests). */
	collectionValues?: (
		sql: postgres.Sql,
		today: string
	) => Promise<{ users: number; date: string | null }>;
	/** The thresholds of the wishlists (fase 10 §8; default `checkWishlist`; injectable in the tests). */
	wishlist?: (
		sql: postgres.Sql,
		today: string
	) => Promise<{ checked: number; fired: number; date: string | null }>;
	/** The new cards of the saved searches (fase 10 §9; default `checkSavedSearches`; injectable in the tests). */
	savedSearches?: (
		db: Db,
		sql: postgres.Sql,
		today: string
	) => Promise<{ newOracles: number; searches: number; found: number }>;
}

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Runs one source and records it in `import_runs`; never throws. */
async function runSource(
	db: Db,
	kind: PriceSource,
	work: (() => Promise<Record<string, number>>) | string
): Promise<ImportResult> {
	if (typeof work === 'string') {
		await db
			.insert(importRuns)
			.values({ kind, status: 'skipped', finishedAt: new Date(), error: work });
		return { status: 'skipped', error: work };
	}
	const [run] = await db.insert(importRuns).values({ kind, status: 'running' }).returning();
	try {
		const counts = await work();
		await db
			.update(importRuns)
			.set({ status: 'succeeded', finishedAt: new Date(), counts })
			.where(eq(importRuns.id, run.id));
		return { status: 'succeeded', counts };
	} catch (err) {
		const error = messageOf(err);
		await db
			.update(importRuns)
			.set({ status: 'failed', finishedAt: new Date(), error })
			.where(eq(importRuns.id, run.id));
		return { status: 'failed', error };
	}
}

async function cardmarket(sql: postgres.Sql, fetchGuide: () => Promise<PriceGuide>, today: string) {
	const guide = await fetchGuide();
	const stored = await storeCardmarket(sql, guide.prices, today);
	return { rows: stored.rows, history_rows: stored.historyRows, duplicates: guide.duplicates };
}

const isFatal = (err: unknown) => /: 40[13] |valuta/.test(messageOf(err));

async function cardtrader(
	sql: postgres.Sql,
	client: CardTraderClient,
	today: string,
	concurrency: number,
	log: (message: string) => void
) {
	await client.info();
	const printingRows = await sql<(PrintingKey & { foil: boolean })[]>`
		SELECT id::text, set_code AS set, collector_number AS cn, lang, 'foil' = ANY(finishes) AS foil
		FROM printings`;
	const printingsById = new Map(printingRows.map((p) => [p.id, p]));
	const printingBySetCnLang = new Map(
		printingRows.map((p) => [setCnLangKey(p.set, p.cn, p.lang), p.id])
	);
	const langsOfSet = new Map<string, Set<string>>();
	const foilSets = new Set<string>();
	for (const p of printingRows) {
		let langs = langsOfSet.get(p.set);
		if (!langs) langsOfSet.set(p.set, (langs = new Set()));
		langs.add(p.lang);
		if (p.foil) foilSets.add(p.set);
	}

	const expansions = await client.expansions(await client.magicGameId());
	// fase 5: the offers of the purchase optimizer, written as the expansions are read
	const offers = await startOffers(sql, printingsById, printingBySetCnLang);
	const blueprints: CtBlueprint[] = [];
	const minima: CtMinimum[] = [];
	const errors: string[] = [];

	async function readExpansion(expansion: { id: number; code: string }) {
		const own = await client.blueprints(expansion.id);
		blueprints.push(...own);
		// the Scryfall sets this expansion's blueprints point to
		const sets = new Set(
			own.flatMap((b) => {
				const set = b.scryfallId ? printingsById.get(b.scryfallId)?.set : undefined;
				return set ? [set] : [];
			})
		);
		const langs = new Set([...sets].flatMap((s) => [...(langsOfSet.get(s) ?? [])]));
		const finishes = [false, ...([...sets].some((s) => foilSets.has(s)) ? [true] : [])];
		for (const lang of langs) {
			const language = toCardTraderLang(lang);
			if (!language) continue;
			for (const foil of finishes) {
				const products = await client.products(expansion.id, { language, foil });
				for (const [blueprintId, list] of products) {
					const other = list.find((o) => o.currency !== 'EUR');
					if (other) {
						throw new Error(
							`La valuta dell'account CardTrader è ${other.currency}: va impostata in EUR`
						);
					}
					minima.push({ blueprintId, lang, foil, ...minimaOf(list, { language, foil }) });
				}
				await offers.add(own, products, { lang, language, foil });
			}
		}
	}

	// A pool of workers over the expansions; a fatal error (token, currency) stops them all.
	const queue = [...expansions];
	let fatal: unknown = null;
	let done = 0;
	async function worker() {
		while (fatal === null && queue.length > 0) {
			const expansion = queue.shift()!;
			try {
				await readExpansion(expansion);
			} catch (err) {
				if (isFatal(err)) fatal = err;
				else errors.push(`${expansion.code}: ${messageOf(err)}`);
			}
			if (++done % 50 === 0 || done === expansions.length) {
				log(`CardTrader: espansione ${done} di ${expansions.length}`);
			}
		}
	}
	await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
	if (fatal !== null || errors.length > expansions.length * MAX_EXPANSION_ERRORS) {
		await abandonOffers(sql);
		if (fatal !== null) throw fatal;
		throw new Error(
			`${errors.length} espansioni su ${expansions.length} illeggibili (${errors[0]})`
		);
	}

	const mapped = mapToPrintings(
		minima,
		new Map(blueprints.map((b) => [b.id, b])),
		printingsById,
		printingBySetCnLang
	);
	let offerCounts = { offers: 0, sellers: 0 };
	const stored = await storeCardTrader(sql, mapped.rows, blueprints, today, async (tx) => {
		offerCounts = await finishOffers(tx, offers, today);
	}).catch(async (err: unknown) => {
		await abandonOffers(sql);
		throw err;
	});
	const shipping = await refreshShipping(sql, client, today, { concurrency });
	return {
		offers: offerCounts.offers,
		sellers: offerCounts.sellers,
		shipping_read: shipping.read,
		shipping_failed: shipping.failed,
		expansions: expansions.length,
		expansion_errors: errors.length,
		blueprints: blueprints.length,
		rows: stored.rows,
		history_rows: stored.historyRows,
		no_near_mint: minima.filter((m) => m.min === null).length,
		no_scryfall_id: mapped.skipped.noScryfallId,
		unknown_scryfall_id: mapped.skipped.unknownScryfallId,
		no_printing_in_lang: mapped.skipped.noPrintingInLang,
		merged: mapped.skipped.merged
	};
}

/** The nightly price job: both sources, then NOTIFY and the healthcheck ping. */
export async function runPrices(deps: PricesDeps): Promise<PricesResult> {
	const { db, sql, sources, today } = deps;
	// The advisory lock is per session, so it lives on a connection reserved for the whole run.
	const reserved = await sql.reserve();
	try {
		const [{ locked }] = await reserved<{ locked: boolean }[]>`
			SELECT pg_try_advisory_lock(${PRICES_LOCK_KEY}) AS locked`;
		if (!locked) {
			const skipped = { status: 'skipped' as const, error: PRICES_ALREADY_RUNNING };
			return { cardmarket: skipped, cardtrader: skipped };
		}
		try {
			const fetchGuide = sources.cardmarket;
			const client = sources.cardtrader;
			const result: PricesResult = {
				cardmarket: await runSource(
					db,
					'cardmarket',
					fetchGuide ? () => cardmarket(sql, fetchGuide, today) : 'Fonte Cardmarket non configurata'
				),
				cardtrader: await runSource(
					db,
					'cardtrader',
					client
						? () =>
								cardtrader(
									sql,
									client,
									today,
									deps.cardtraderConcurrency ?? CARDTRADER_CONCURRENCY,
									deps.log ?? (() => {})
								)
						: 'CARDTRADER_TOKEN non impostata'
				)
			};
			const statuses = [result.cardmarket.status, result.cardtrader.status];
			if (statuses.includes('succeeded')) {
				// before the notification, so the reloaded index carries them; a failure only leaves yesterday's
				await (deps.trends ?? computeTrends)(sql).catch((err) =>
					console.error(`Price trends failed: ${messageOf(err)}`)
				);
				// the «Valore reale» line of the collections (fase 10 §5): only with today's Cardmarket prices
				if (result.cardmarket.status === 'succeeded')
					await (deps.collectionValues ?? snapshotCollectionValues)(sql, today).catch((err) =>
						console.error(`Collection values failed: ${messageOf(err)}`)
					);
				// the wishlist thresholds (fase 10 §8): only with today's CardTrader prices
				if (result.cardtrader.status === 'succeeded')
					await (deps.wishlist ?? checkWishlist)(sql, today).catch((err) =>
						console.error(`Wishlist check failed: ${messageOf(err)}`)
					);
				await sql`NOTIFY cards_updated`;
			}
			// the new cards of the saved searches (fase 10 §9): they come from the import, so whatever the
			// price sources did
			await (deps.savedSearches ?? checkSavedSearches)(db, sql, today).catch((err) =>
				console.error(`Saved searches check failed: ${messageOf(err)}`)
			);
			// once a day with the job; a failure here costs only disk space, so it is just logged
			await compactHistory(sql, today).catch((err) =>
				console.error(`Price history retention failed: ${messageOf(err)}`)
			);
			// the natural-language search log (180 days) and cache (7 days) ride the same nightly job
			await purgeNl(sql).catch((err) =>
				console.error(`Natural-language log retention failed: ${messageOf(err)}`)
			);
			// suggestions and reports (phase 8): 12 months
			await purgeFeedback(sql).catch((err) =>
				console.error(`Feedback retention failed: ${messageOf(err)}`)
			);
			// expired sessions (phase 4): the others go on first use
			await purgeSessions(sql).catch((err) =>
				console.error(`Session cleanup failed: ${messageOf(err)}`)
			);
			if (deps.healthcheckUrl) {
				const ok = statuses.every((s) => s === 'succeeded');
				await ping(
					ok ? deps.healthcheckUrl : `${deps.healthcheckUrl}/fail`,
					deps.fetchImpl ?? fetch
				);
			}
			return result;
		} finally {
			await reserved`SELECT pg_advisory_unlock(${PRICES_LOCK_KEY})`;
		}
	} finally {
		reserved.release();
	}
}
