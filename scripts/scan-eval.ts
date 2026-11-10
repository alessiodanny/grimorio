/**
 * Precision check of the card scan (spec fase 10 parte H §5). Reads a folder of real photos (outside
 * the repository) with `answers.json` beside them: `[{ file, set, number, lang, foil, note? }]`.
 *
 *   pnpm scan:eval --dir <folder> --check     answers only: free, writes <folder>/answers-check.md
 *   pnpm scan:eval --dir <folder> [--model claude-haiku-5-5] [--effort low] [--files a.jpg,b.jpg] [--limit N]
 *
 * SPENDS ANTHROPIC CREDIT (except --check). Each photo is prepared as the browser does (orientation
 * applied, long side 1,000 px, JPEG 85, no metadata), read by Claude and matched in the index of the
 * local database. Env: DATABASE_URL, ANTHROPIC_API_KEY. Details in tests/scan/results/ (not committed;
 * file names only, never the images).
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { extname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

// The query engine imports its modules without an extension (as in scripts/nl-eval.ts).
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

const { default: sharp } = await import('sharp');
const { createDb } = await import('../src/lib/server/db/client.ts');
const { loadIndex, printingKey } = await import('../src/lib/server/index/build.ts');
const { costUsd } = await import('../src/lib/server/nl/config.ts');
const { scanConfig } = await import('../src/lib/server/scan/config.ts');
const { createClaudeReader } = await import('../src/lib/server/scan/reader.ts');
const { matchReading } = await import('../src/lib/server/scan/match.ts');
const { buildScanPrompt } = await import('../src/lib/server/scan/prompt.ts');
const { scoreRun, THRESHOLDS } = await import('./scan-score.ts');
type EvalEntry = import('./scan-score.ts').EvalEntry;

interface Answer {
	file: string;
	set: string;
	number: string;
	lang: string;
	foil: boolean;
	note?: string;
}

const { values: args } = parseArgs({
	options: {
		dir: { type: 'string' },
		model: { type: 'string' },
		effort: { type: 'string' },
		files: { type: 'string' },
		limit: { type: 'string' },
		check: { type: 'boolean', default: false }
	}
});
if (!args.dir) throw new Error('--dir <folder with the photos and answers.json> is needed');
const dir = resolve(args.dir);
const PHOTO = /\.(jpe?g|png|webp)$/i;

const photos = readdirSync(dir)
	.filter((f) => PHOTO.test(f) || /\.hei[cf]$/i.test(f))
	.sort();
const heic = photos.filter((f) => /\.hei[cf]$/i.test(f));
if (heic.length)
	throw new Error(
		`HEIC photos are not read: convert them first, for example sips -s format jpeg ${heic[0]} --out ${heic[0].replace(extname(heic[0]), '.jpg')}`
	);
const answers: Answer[] = JSON.parse(readFileSync(join(dir, 'answers.json'), 'utf8'));
const byFile = new Map(answers.map((a) => [a.file, a]));

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is not set');
const { db, sql } = createDb(databaseUrl);

try {
	const index = await loadIndex(db);
	console.error(`index: ${index.cards.length} cards`);

	// 1. every photo has an answer, and every answer is a printing of the index
	const problems: string[] = [];
	for (const file of photos) if (!byFile.has(file)) problems.push(`${file}: no answer`);
	const resolved = new Map<string, EvalEntry['expected'] & { name: string }>();
	for (const a of answers) {
		if (!photos.includes(a.file)) {
			problems.push(`${a.file}: no such photo`);
			continue;
		}
		const set = a.set.toLowerCase();
		const lang = a.lang.toLowerCase();
		const card =
			index.byPrinting.get(printingKey(set, a.number, lang)) ??
			index.byPrinting.get(printingKey(set, a.number, 'en'));
		const printing = card?.printings.find(
			(p) => p.set === set && p.cn === a.number && (p.lang === lang || p.lang === 'en')
		);
		if (!card || !printing) {
			problems.push(`${a.file}: ${set} ${a.number} ${lang} is not in the index`);
			continue;
		}
		resolved.set(a.file, {
			oracleId: card.oracleId,
			set,
			cn: a.number,
			lang,
			foil: a.foil,
			year: Number(printing.released.slice(0, 4)),
			name: card.name
		});
	}
	const table = [
		'| file | carta | set | numero | lingua | foil | anno | nota |',
		'|---|---|---|---|---|---|---|---|',
		...answers.map((a) => {
			const r = resolved.get(a.file);
			return `| ${a.file} | ${r?.name ?? '**?**'} | ${a.set.toUpperCase()} | ${a.number} | ${a.lang} | ${a.foil ? 'sì' : 'no'} | ${r?.year ?? ''} | ${a.note ?? ''} |`;
		})
	].join('\n');
	writeFileSync(join(dir, 'answers-check.md'), `${table}\n`);
	console.error(`answers: ${resolved.size} resolved, ${problems.length} problems`);
	for (const p of problems) console.error(`  ${p}`);
	if (args.check) process.exit(problems.length ? 1 : 0);
	if (problems.length) throw new Error('Fix the answers first (pnpm scan:eval --check)');

	// 2. read and match every photo, one at a time
	const config = scanConfig({
		ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
		SCAN_MODEL: args.model ?? process.env.SCAN_MODEL,
		SCAN_EFFORT: args.effort ?? process.env.SCAN_EFFORT
	});
	if (!config) throw new Error('ANTHROPIC_API_KEY and a known --model are needed');
	const reader = createClaudeReader(config);
	let files = photos;
	if (args.files) {
		const wanted = new Set(args.files.split(','));
		files = files.filter((f) => wanted.has(f));
	}
	if (args.limit) files = files.slice(0, Number(args.limit));
	console.error(
		`model ${config.model}, effort ${config.effort}, prompt ${buildScanPrompt().version}, ${files.length} photos`
	);

	const entries: (EvalEntry & { costUsd: number; reading: unknown; error: string | null })[] = [];
	for (const file of files) {
		const expected = resolved.get(file)!;
		const photo = new Uint8Array(
			await sharp(join(dir, file))
				.rotate()
				.resize({ width: 1000, height: 1000, fit: 'inside', withoutEnlargement: true })
				.jpeg({ quality: 85 })
				.toBuffer()
		);
		let error: string | null = null;
		let call = null;
		const started = performance.now();
		try {
			call = await reader.read(photo);
		} catch (err) {
			error = err instanceof Error ? err.message : String(err);
		}
		const result = matchReading(index, call?.reading ?? null);
		const latencyMs = Math.round(performance.now() - started);
		const entry = {
			file,
			expected,
			result,
			latencyMs,
			costUsd: call ? costUsd(call.model, call.usage) : 0,
			reading: call?.reading ?? null,
			error
		};
		entries.push(entry);
		const got =
			result.status === 'recognized'
				? `${result.candidate.set} ${result.candidate.cn} ${result.candidate.lang}`
				: result.status === 'uncertain'
					? result.candidates.map((c) => `${c.set} ${c.cn}`).join(', ')
					: (error ?? '-');
		console.error(
			`${file}: ${expected.name} ${expected.set} ${expected.cn} ${expected.lang} → ${result.status} ${got} (${latencyMs} ms)`
		);
	}

	// 3. summary
	const run = scoreRun(entries);
	const pct = (r: number) => `${(r * 100).toFixed(1)}%`;
	const mark = (ok: boolean) => (ok ? 'ok  ' : 'FAIL');
	const cost = entries.reduce((sum, e) => sum + e.costUsd, 0);
	console.log(`\n${config.model} (effort ${config.effort}), prompt ${buildScanPrompt().version}`);
	console.log(
		`${mark(run.pass.exact)} exact printing (from ${THRESHOLDS.modernFrom}): ${run.exact.hits}/${run.exact.total} = ${pct(run.exact.rate)} (>= ${pct(THRESHOLDS.exact)})`
	);
	console.log(
		`${mark(run.pass.name)} right card: ${run.name.hits}/${run.name.total} = ${pct(run.name.rate)} (>= ${pct(THRESHOLDS.name)})`
	);
	console.log(
		`${mark(run.pass.wrong)} wrong printing recognized: ${run.wrong.count}/${run.total} = ${pct(run.wrong.rate)} (<= ${pct(THRESHOLDS.wrong)})`
	);
	console.log(
		`${mark(run.pass.latency)} median time: ${run.latencyMedianMs} ms (<= ${THRESHOLDS.latencyMs} ms)`
	);
	console.log(`foil read right: ${run.foil.hits}/${run.foil.total} (informative)`);
	console.log(
		`cost $${cost.toFixed(4)} ($${(cost / Math.max(1, entries.length)).toFixed(6)} per photo); ok: ${run.ok}`
	);

	const out = new URL('../tests/scan/results/', import.meta.url);
	mkdirSync(out, { recursive: true });
	const file = new URL(
		`${new Date().toISOString().replace(/[:.]/g, '-')}-${config.model}-${config.effort}.json`,
		out
	);
	writeFileSync(file, JSON.stringify({ model: config.model, summary: run, entries }, null, '\t'));
	console.log(`details: ${file.pathname}`);
} finally {
	await sql.end();
}
