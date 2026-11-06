/**
 * The measures of the scan's precision check (spec fase 10 parte H §5), from the results of
 * `pnpm scan:eval`. The time threshold is 2.5 s: the command measures reading and choice, and leaves
 * 0.5 s for shrinking the photo in the browser and sending it (plan, Task 3).
 */
import type { ScanResult } from '../src/lib/scan/types.ts';

export interface EvalEntry {
	file: string;
	expected: {
		oracleId: string;
		set: string;
		cn: string;
		lang: string;
		foil: boolean;
		year: number;
	};
	result: ScanResult;
	latencyMs: number;
}

interface Rate {
	hits: number;
	total: number;
	rate: number;
}

export interface EvalSummary {
	total: number;
	/** Cards from 2014 on: the exact printing recognized. */
	exact: Rate;
	/** Every card: the right card among recognized and uncertain rows. */
	name: Rate;
	/** Every card: a wrong printing given as recognized. */
	wrong: { count: number; rate: number };
	latencyMedianMs: number;
	/** Foil read right, informative only. */
	foil: Rate;
	pass: { exact: boolean; name: boolean; wrong: boolean; latency: boolean };
	ok: boolean;
}

export const THRESHOLDS = {
	exact: 0.9,
	name: 0.95,
	wrong: 0.02,
	latencyMs: 2500,
	modernFrom: 2014
};

const rate = (hits: number, total: number): Rate => ({
	hits,
	total,
	rate: total ? hits / total : 0
});

function median(values: number[]): number {
	if (values.length === 0) return 0;
	const sorted = [...values].sort((a, b) => a - b);
	const mid = Math.floor(sorted.length / 2);
	return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

const samePrinting = (e: EvalEntry) =>
	e.result.status === 'recognized' &&
	e.result.candidate.set === e.expected.set &&
	e.result.candidate.cn === e.expected.cn &&
	e.result.candidate.lang === e.expected.lang;

export function scoreRun(entries: EvalEntry[]): EvalSummary {
	const modern = entries.filter((e) => e.expected.year >= THRESHOLDS.modernFrom);
	const rightCard = entries.filter(
		(e) =>
			(e.result.status === 'recognized' && e.result.candidate.oracleId === e.expected.oracleId) ||
			(e.result.status === 'uncertain' &&
				e.result.candidates.some((c) => c.oracleId === e.expected.oracleId))
	);
	const wrong = entries.filter((e) => e.result.status === 'recognized' && !samePrinting(e));
	const read = entries.filter((e) => e.result.status !== 'unrecognized');
	const foilRight = read.filter((e) => 'foil' in e.result && e.result.foil === e.expected.foil);

	const exact = rate(modern.filter(samePrinting).length, modern.length);
	const name = rate(rightCard.length, entries.length);
	const wrongRate = entries.length ? wrong.length / entries.length : 0;
	const latencyMedianMs = median(entries.map((e) => e.latencyMs));
	const pass = {
		exact: exact.rate >= THRESHOLDS.exact,
		name: name.rate >= THRESHOLDS.name,
		wrong: wrongRate <= THRESHOLDS.wrong,
		latency: latencyMedianMs <= THRESHOLDS.latencyMs
	};
	return {
		total: entries.length,
		exact,
		name,
		wrong: { count: wrong.length, rate: wrongRate },
		latencyMedianMs,
		foil: rate(foilRight.length, read.length),
		pass,
		ok: Object.values(pass).every(Boolean)
	};
}
