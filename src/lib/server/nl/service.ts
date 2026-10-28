/**
 * Natural-language search (spec fase 3 §3): cache → per-IP limit → daily budget → Claude →
 * parser validation (one retry with the error) → cache and log. The log has no IP.
 */
import { and, eq, gte, sql } from 'drizzle-orm';
import { compileQuery } from '../../query/compile.ts';
import '../../query/operators/all.ts';
import { parse } from '../../query/parser.ts';
import type { Db } from '../db/client.ts';
import { nlCache, nlRequests, type NlStatus } from '../db/schema.ts';
import type { SearchIndex } from '../index/build.ts';
import type { RateLimiter } from '../rate-limit.ts';
import { search } from '../search/search.ts';
import { costUsd, type NlConfig } from './config.ts';
import { normalizePhrase } from './normalize.ts';
import { buildSystemPrompt } from './prompt.ts';
import type { Translation, TranslatorCall, Translator } from './translator.ts';

export type { NlStatus };

export interface NlResult {
	status: NlStatus;
	query?: string;
	explanation?: string;
	error?: string;
	cached?: boolean;
	retryAfterS?: number;
}

export interface NlDeps {
	db: Db;
	config: NlConfig | null;
	translator: Translator | null;
	limiter: RateLimiter;
	index: () => SearchIndex | null;
	now?: () => Date;
}

const CACHE_DAYS = 7;
const DAY_MS = 86_400_000;

/** Why `query` cannot run: a parse error, an empty query or compiler warnings; null when it is fine. */
export function queryProblem(query: string): string | null {
	const parsed = parse(query);
	if (!parsed.ok) {
		const { code, message, params } = parsed.error;
		return `${code}: ${message} ${JSON.stringify(params)}`;
	}
	if (parsed.ast === null) return 'empty query';
	const warnings = compileQuery(parsed.ast).warnings;
	return warnings.length
		? warnings.map((w) => `${w.code}: ${w.message} ${JSON.stringify(w.params)}`).join('; ')
		: null;
}

const startOfUtcDay = (now: Date) =>
	new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

export function createNlService(deps: NlDeps) {
	const { db, config, translator, limiter, index } = deps;
	const now = deps.now ?? (() => new Date());
	const prompt = buildSystemPrompt();

	function resultCount(query: string): number | null {
		const current = index();
		if (!current) return null;
		const response = search(current, query, { page: 1, cache: false });
		return response.ok ? response.total : null;
	}

	async function cached(key: string, locale: string, model: string, at: Date) {
		const [hit] = await db
			.select()
			.from(nlCache)
			.where(
				and(
					eq(nlCache.normalizedText, key),
					eq(nlCache.locale, locale),
					eq(nlCache.model, model),
					eq(nlCache.promptVersion, prompt.version),
					gte(nlCache.createdAt, new Date(at.getTime() - CACHE_DAYS * DAY_MS))
				)
			);
		return hit;
	}

	async function spentToday(at: Date): Promise<number> {
		const [{ total }] = await db
			.select({ total: sql<string>`coalesce(sum(${nlRequests.costUsd}), 0)` })
			.from(nlRequests)
			.where(gte(nlRequests.createdAt, startOfUtcDay(at)));
		return Number(total);
	}

	return {
		async translate(text: string, locale: 'it' | 'en', ip: string): Promise<NlResult> {
			if (!config || !translator) return { status: 'disabled' };
			const at = now();
			const key = normalizePhrase(text);
			const base = {
				createdAt: at,
				text,
				locale,
				model: config.model,
				promptVersion: prompt.version
			};

			const hit = await cached(key, locale, config.model, at);
			if (hit) {
				await db
					.update(nlCache)
					.set({ hits: sql`${nlCache.hits} + 1` })
					.where(
						and(
							eq(nlCache.normalizedText, key),
							eq(nlCache.locale, locale),
							eq(nlCache.model, config.model),
							eq(nlCache.promptVersion, prompt.version)
						)
					);
				await db.insert(nlRequests).values({
					...base,
					status: hit.status,
					query: hit.status === 'ok' ? hit.query : null,
					cached: true,
					resultCount: hit.status === 'ok' ? resultCount(hit.query) : null
				});
				return hit.status === 'ok'
					? { status: 'ok', query: hit.query, explanation: hit.explanation, cached: true }
					: { status: 'unsupported', explanation: hit.explanation, cached: true };
			}

			const allowed = limiter.check(ip, at.getTime());
			if (!allowed.ok) return { status: 'limited', retryAfterS: allowed.retryAfterS };
			if ((await spentToday(at)) >= config.dailyBudgetUsd) return { status: 'budget' };

			const calls: TranslatorCall[] = [];
			const log = async (
				fields: Partial<typeof nlRequests.$inferInsert> & { status: NlStatus }
			) => {
				const tokens = (pick: (c: TranslatorCall) => number | null | undefined) =>
					calls.reduce((sum, c) => sum + (pick(c) ?? 0), 0);
				await db.insert(nlRequests).values({
					...base,
					cached: false,
					attempts: calls.length,
					inputTokens: tokens((c) => c.usage.input_tokens),
					cacheReadTokens: tokens((c) => c.usage.cache_read_input_tokens),
					cacheWriteTokens: tokens((c) => c.usage.cache_creation_input_tokens),
					outputTokens: tokens((c) => c.usage.output_tokens),
					costUsd: calls.reduce((sum, c) => sum + costUsd(c.model, c.usage), 0),
					latencyMs: tokens((c) => c.latencyMs),
					...fields
				});
			};

			let translation: Translation | null = null;
			let problem: string | null = null;
			try {
				for (let attempt = 0; attempt < 2; attempt++) {
					const previous =
						translation && problem ? { query: translation.query, error: problem } : undefined;
					const call = await translator.translate(text, locale, previous);
					calls.push(call);
					translation = call.translation;
					if (!translation || translation.status === 'unsupported') break;
					problem = queryProblem(translation.query);
					if (!problem) break;
				}
			} catch (err) {
				console.error(`[nl] translation failed: ${err instanceof Error ? err.message : err}`);
				await log({ status: 'error' });
				return { status: 'error' };
			}

			if (!translation) {
				await log({ status: 'error' });
				return { status: 'error' };
			}
			if (translation.status === 'ok' && problem) {
				await log({ status: 'invalid', query: translation.query });
				return { status: 'invalid', query: translation.query, error: problem };
			}

			await db
				.insert(nlCache)
				.values({
					normalizedText: key,
					locale,
					model: config.model,
					promptVersion: prompt.version,
					status: translation.status,
					query: translation.query,
					explanation: translation.explanation,
					createdAt: at
				})
				.onConflictDoUpdate({
					target: [nlCache.normalizedText, nlCache.locale, nlCache.model, nlCache.promptVersion],
					set: {
						status: translation.status,
						query: translation.query,
						explanation: translation.explanation,
						createdAt: at,
						hits: 0
					}
				});

			if (translation.status === 'unsupported') {
				await log({ status: 'unsupported' });
				return { status: 'unsupported', explanation: translation.explanation, cached: false };
			}
			await log({
				status: 'ok',
				query: translation.query,
				resultCount: resultCount(translation.query)
			});
			return {
				status: 'ok',
				query: translation.query,
				explanation: translation.explanation,
				cached: false
			};
		},

		/** Query and explanation of a phrase translated before (any age), for the results page. */
		async explanationFor(
			text: string,
			locale: 'it' | 'en'
		): Promise<{ query: string; explanation: string } | null> {
			if (!config) return null;
			const [hit] = await db
				.select({ query: nlCache.query, explanation: nlCache.explanation })
				.from(nlCache)
				.where(
					and(
						eq(nlCache.normalizedText, normalizePhrase(text)),
						eq(nlCache.locale, locale),
						eq(nlCache.model, config.model),
						eq(nlCache.promptVersion, prompt.version),
						eq(nlCache.status, 'ok')
					)
				);
			return hit ?? null;
		}
	};
}
