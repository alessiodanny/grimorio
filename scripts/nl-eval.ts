/**
 * Eval of the natural-language search (spec fase 3 §7). Translates every phrase of
 * tests/nl/phrases.json with the real translator (one retry after a parser error, like the service;
 * no cache, no limits), runs the generated and the reference queries on the real index of the local
 * database and compares the sets of cards found.
 *
 *   pnpm nl:eval --check                      references only: free, no Claude call
 *   pnpm nl:eval --model claude-haiku-5-5 [--effort low] [--limit N] [--ids 1,5,9]
 *
 * SPENDS ANTHROPIC CREDIT (except --check). Env: DATABASE_URL, ANTHROPIC_API_KEY.
 * Details in tests/nl/results/<time>-<model>.json (not committed).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { parseArgs } from 'node:util';

// The query engine imports its modules without an extension (Vite resolves them in the app
// bundle); plain Node needs the `.ts` added (as in deploy/measure-p95.ts).
registerHooks({
	resolve(specifier, context, nextResolve) {
		if (/^\.\.?\//.test(specifier) && !/\.[cm]?[jt]s$/.test(specifier)) {
			try {
				return nextResolve(specifier, context);
			} catch {
				return nextResolve(`${specifier}.ts`, context);
			}
		}
		return nextResolve(specifier, context);
	}
});

const { createDb } = await import('../src/lib/server/db/client.ts');
const { loadIndex } = await import('../src/lib/server/index/build.ts');
const { search } = await import('../src/lib/server/search/search.ts');
const { costUsd, nlConfig } = await import('../src/lib/server/nl/config.ts');
const { queryProblem } = await import('../src/lib/server/nl/service.ts');
const { createClaudeTranslator } = await import('../src/lib/server/nl/translator.ts');
const { buildSystemPrompt } = await import('../src/lib/server/nl/prompt.ts');

interface EvalPhrase {
	id: number;
	lang: 'it' | 'en';
	category: string;
	phrase: string;
	expected: 'ok' | 'unsupported';
	query: string;
}

const { values: args } = parseArgs({
	options: {
		model: { type: 'string' },
		effort: { type: 'string' },
		limit: { type: 'string' },
		ids: { type: 'string' },
		check: { type: 'boolean', default: false }
	}
});

let phrases: EvalPhrase[] = JSON.parse(
	readFileSync(new URL('../tests/nl/phrases.json', import.meta.url), 'utf8')
);
if (args.ids) {
	const wanted = new Set(args.ids.split(',').map(Number));
	phrases = phrases.filter((p) => wanted.has(p.id));
}
if (args.limit) phrases = phrases.slice(0, Number(args.limit));

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is not set');
const { db, sql } = createDb(databaseUrl);

const MAX_PAGES = 50; // 3,000 cards: enough for a comparison, a reference should be far smaller

type Index = Awaited<ReturnType<typeof loadIndex>>;
/** Oracle ids of every card the query finds (all pages), or the parse error. */
function cardsOf(index: Index, query: string): { ids: Set<string>; truncated: boolean } | string {
	const ids = new Set<string>();
	for (let page = 1; page <= MAX_PAGES; page++) {
		const response = search(index, query, { page, cache: false });
		if (!response.ok) return response.error.message;
		for (const row of response.results) ids.add(row.oracleId);
		if (!response.hasMore) return { ids, truncated: false };
	}
	return { ids, truncated: true };
}

const jaccard = (a: Set<string>, b: Set<string>) => {
	if (a.size === 0 && b.size === 0) return 1;
	let both = 0;
	for (const id of a) if (b.has(id)) both++;
	return both / (a.size + b.size - both);
};

const percentile = (values: number[], p: number) => {
	if (values.length === 0) return 0;
	const sorted = [...values].sort((x, y) => x - y);
	return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
};

try {
	const started = performance.now();
	const index = await loadIndex(db);
	console.error(
		`index: ${index.cards.length} cards in ${Math.round(performance.now() - started)} ms`
	);

	// 1. the references must find something on the real data
	const references = new Map<number, Set<string>>();
	let badReferences = 0;
	for (const p of phrases.filter((x) => x.expected === 'ok')) {
		const found = cardsOf(index, p.query);
		if (typeof found === 'string' || found.ids.size === 0 || found.truncated) {
			badReferences++;
			const why =
				typeof found === 'string' ? found : found.truncated ? 'too many cards' : 'no cards';
			console.error(`reference #${p.id} "${p.query}": ${why}`);
		} else references.set(p.id, found.ids);
	}
	console.error(`references: ${references.size} usable, ${badReferences} to fix`);
	if (args.check) process.exit(badReferences === 0 ? 0 : 1);
	if (badReferences > 0) throw new Error('Fix the references first (pnpm nl:eval --check)');

	// 2. translate and compare
	const config = nlConfig({
		ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
		NL_MODEL: args.model ?? process.env.NL_MODEL,
		NL_EFFORT: args.effort ?? process.env.NL_EFFORT
	});
	if (!config) throw new Error('ANTHROPIC_API_KEY and a known --model are needed');
	const translator = createClaudeTranslator(config);
	console.error(
		`model ${config.model}, effort ${config.effort}, prompt ${buildSystemPrompt().version}, ${phrases.length} phrases`
	);

	interface EvalResult extends EvalPhrase {
		status: string;
		got: string | null;
		explanation: string | null;
		attempts: number;
		correct: boolean;
		similarity: number | null;
		costUsd: number;
		latencyMs: number;
		cacheRead: number;
		error: string | null;
	}
	const results: EvalResult[] = [];
	for (const p of phrases) {
		const calls = [];
		let translation = null;
		let problem: string | null = null;
		let error: string | null = null;
		try {
			for (let attempt = 0; attempt < 2; attempt++) {
				const previous =
					translation && problem ? { query: translation.query, error: problem } : undefined;
				const call = await translator.translate(p.phrase, p.lang, previous);
				calls.push(call);
				translation = call.translation;
				if (!translation || translation.status === 'unsupported') break;
				problem = queryProblem(translation.query);
				if (!problem) break;
			}
		} catch (err) {
			error = err instanceof Error ? err.message : String(err);
		}
		const status = error || !translation ? 'error' : problem ? 'invalid' : translation.status;
		let correct = false;
		let similarity: number | null = null;
		if (p.expected === 'unsupported') correct = status === 'unsupported';
		else if (status === 'ok' && translation) {
			const got = cardsOf(index, translation.query);
			if (typeof got !== 'string') {
				similarity = jaccard(references.get(p.id)!, got.ids);
				correct = similarity === 1;
			}
		}
		const cost = calls.reduce((sum, c) => sum + costUsd(c.model, c.usage), 0);
		const latencyMs = calls.reduce((sum, c) => sum + c.latencyMs, 0);
		const cacheRead = calls.reduce((sum, c) => sum + (c.usage.cache_read_input_tokens ?? 0), 0);
		results.push({
			...p,
			status,
			got: translation?.query ?? null,
			explanation: translation?.explanation ?? null,
			attempts: calls.length,
			correct,
			similarity,
			costUsd: cost,
			latencyMs,
			cacheRead,
			error
		});
		console.error(
			`${correct ? 'ok  ' : 'FAIL'} #${p.id} [${p.category}] ${p.phrase} → ${translation?.query || status}` +
				(similarity !== null && !correct ? ` (jaccard ${similarity.toFixed(2)})` : '')
		);
	}

	// 3. summary
	const rate = (list: typeof results) =>
		list.length ? `${list.filter((r) => r.correct).length}/${list.length}` : '-';
	const categories = [...new Set(results.map((r) => r.category))];
	console.log(`\n${config.model} (effort ${config.effort}), prompt ${buildSystemPrompt().version}`);
	console.log(`translatable: ${rate(results.filter((r) => r.expected === 'ok'))}`);
	console.log(`impossible:   ${rate(results.filter((r) => r.expected === 'unsupported'))}`);
	console.log(
		`by language:  it ${rate(results.filter((r) => r.lang === 'it'))}, en ${rate(results.filter((r) => r.lang === 'en'))}`
	);
	for (const c of categories)
		console.log(`  ${c.padEnd(12)} ${rate(results.filter((r) => r.category === c))}`);
	const latencies = results.map((r) => r.latencyMs);
	const totalCost = results.reduce((sum, r) => sum + r.costUsd, 0);
	console.log(
		`latency p50 ${percentile(latencies, 50)} ms, p95 ${percentile(latencies, 95)} ms; ` +
			`retries ${results.filter((r) => r.attempts > 1).length}; ` +
			`cost $${totalCost.toFixed(4)} ($${(totalCost / results.length).toFixed(6)} per phrase); ` +
			`prompt from cache on ${results.filter((r) => r.cacheRead > 0).length}/${results.length}`
	);

	const dir = new URL('../tests/nl/results/', import.meta.url);
	mkdirSync(dir, { recursive: true });
	const file = new URL(
		`${new Date().toISOString().replace(/[:.]/g, '-')}-${config.model}-${config.effort}.json`,
		dir
	);
	writeFileSync(
		file,
		JSON.stringify({ model: config.model, effort: config.effort, results }, null, '\t')
	);
	console.log(`details: ${file.pathname}`);
} finally {
	await sql.end();
}
