import { describe, expect, it } from 'vitest';
import type { Candidate, ScanResult } from '#lib/scan/types.ts';
import { scoreRun, type EvalEntry } from '../../../scripts/scan-score.ts';

const candidate = (over: Partial<Candidate> = {}): Candidate => ({
	oracleId: 'bolt',
	printingId: 'p1',
	name: 'Lightning Bolt',
	printedName: null,
	set: 'fdc',
	cn: '163',
	lang: 'en',
	image: null,
	finishes: ['nonfoil'],
	trend: null,
	trendFoil: null,
	released: '2024-11-15',
	...over
});
const expected = { oracleId: 'bolt', set: 'fdc', cn: '163', lang: 'en', foil: false, year: 2024 };
const recognized = (over: Partial<Candidate> = {}): ScanResult => ({
	status: 'recognized',
	candidate: candidate(over),
	foil: false
});
const entry = (result: ScanResult, over: Partial<EvalEntry> = {}): EvalEntry => ({
	file: 'a.jpg',
	expected,
	result,
	latencyMs: 1000,
	...over
});
const unrecognized: ScanResult = { status: 'unrecognized', name: null };

describe('scoreRun', () => {
	it('counts the exact printing of modern cards against 90%', () => {
		const run = scoreRun([...Array(9)].map(() => entry(recognized())).concat(entry(unrecognized)));
		expect(run.exact).toMatchObject({ hits: 9, total: 10, rate: 0.9 });
		expect(run.pass.exact).toBe(true);
	});

	it('leaves old cards out of the exact printing but not out of the right card', () => {
		const old = { ...expected, year: 2010 };
		const run = scoreRun([entry(recognized(), { expected: old }), entry(recognized())]);
		expect(run.exact.total).toBe(1);
		expect(run.name.total).toBe(2);
	});

	it('counts an uncertain row with the right card as the right card only', () => {
		const run = scoreRun([
			entry({
				status: 'uncertain',
				candidates: [candidate({ oracleId: 'x' }), candidate()],
				foil: false
			})
		]);
		expect(run.name.hits).toBe(1);
		expect(run.exact.hits).toBe(0);
		expect(run.wrong.count).toBe(0);
	});

	it('counts a recognized row with another number as wrong', () => {
		const run = scoreRun(
			[entry(recognized({ cn: '164' }))].concat([...Array(39)].map(() => entry(recognized())))
		);
		expect(run.wrong).toMatchObject({ count: 1, rate: 0.025 });
		expect(run.pass.wrong).toBe(false);
		expect(run.ok).toBe(false);
	});

	it('takes the median time', () => {
		const run = scoreRun([100, 200, 4000].map((latencyMs) => entry(recognized(), { latencyMs })));
		expect(run.latencyMedianMs).toBe(200);
		expect(run.pass.latency).toBe(true);
	});

	it('counts the Italian language on the English printing as exact', () => {
		const it = { ...expected, lang: 'it' };
		expect(scoreRun([entry(recognized({ lang: 'it' }), { expected: it })]).exact.hits).toBe(1);
		expect(scoreRun([entry(recognized({ lang: 'en' }), { expected: it })]).wrong.count).toBe(1);
	});

	it('passes when every threshold holds', () => {
		const run = scoreRun([...Array(20)].map(() => entry(recognized())));
		expect(run.ok).toBe(true);
		expect(run.foil).toMatchObject({ hits: 20, total: 20 });
	});
});
