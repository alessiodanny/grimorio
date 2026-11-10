import { describe, expect, it } from 'vitest';
import {
	addReading,
	afterConfirm,
	confirmable,
	applyError,
	applyResult,
	choose,
	confirmRows,
	finishFor,
	removeRow,
	restore,
	rowPrice,
	setCondition,
	setFinish,
	setQuantity,
	totals,
	type ScanRow
} from '../../../src/lib/scan/rows.ts';
import type { Candidate, ScanResult } from '../../../src/lib/scan/types.ts';

const candidate = (over: Partial<Candidate> = {}): Candidate => ({
	oracleId: 'sol',
	printingId: 'fdc-286',
	name: 'Sol Ring',
	printedName: null,
	set: 'fdc',
	cn: '286',
	lang: 'en',
	image: null,
	finishes: ['nonfoil', 'foil'],
	trend: 1.5,
	trendFoil: 4,
	released: '2024-11-15',
	...over
});
const recognized = (over: Partial<Candidate> = {}, foil = false): ScanResult => ({
	status: 'recognized',
	candidate: candidate(over),
	foil
});

/** Rows after reading photos `a`, `b`, … in order, each answered by `results`. */
function burst(...results: ScanResult[]): ScanRow[] {
	let rows: ScanRow[] = [];
	results.forEach((result, i) => {
		rows = addReading(rows, `r${i}`, i);
		rows = applyResult(rows, `r${i}`, result);
	});
	return rows;
}

describe('rows of the burst', () => {
	it('puts a new reading on top', () => {
		let rows = addReading([], 'a', 0);
		rows = addReading(rows, 'b', 1);
		expect(rows.map((r) => [r.id, r.state])).toEqual([
			['b', 'reading'],
			['a', 'reading']
		]);
		expect(rows[0]).toMatchObject({ quantity: 1, condition: 'NM', finish: 'nonfoil' });
	});

	it('starts foil when the model saw foil and the printing has it', () => {
		const [row] = burst(recognized({}, true));
		expect(row).toMatchObject({ state: 'recognized', finish: 'foil', lang: 'en' });
		expect(rowPrice(row)).toBe(4);
	});

	it('adds a copy when the same printing comes back', () => {
		const rows = burst(recognized(), recognized());
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ id: 'r0', quantity: 2 });
	});

	it('keeps another finish apart', () => {
		expect(burst(recognized(), recognized({}, true))).toHaveLength(2);
	});

	it('merges an uncertain row chosen like an existing one', () => {
		let rows = burst(recognized(), {
			status: 'uncertain',
			candidates: [candidate(), candidate({ printingId: 'trc-499', set: 'trc', cn: '499' })],
			foil: false
		});
		expect(rows[0]).toMatchObject({ state: 'uncertain' });
		rows = choose(rows, 'r1', rows[0].candidates[0]);
		expect(rows).toHaveLength(1);
		expect(rows[0].quantity).toBe(2);
	});

	it('keeps the language read on an unrecognized row', () => {
		const [row] = burst({ status: 'unrecognized', name: 'Anelo Solare', lang: 'it' });
		expect(row).toMatchObject({ state: 'unrecognized', lang: 'it' });
	});

	it('keeps the name read of an unrecognized row, and errors', () => {
		let rows = burst({ status: 'unrecognized', name: 'Sol Rnig' });
		expect(rows[0]).toMatchObject({ state: 'unrecognized', readName: 'Sol Rnig' });
		rows = addReading(rows, 'x', 9);
		rows = applyError(rows, 'x', 'budget');
		expect(rows[0]).toMatchObject({ state: 'error', error: 'budget' });
	});

	it('changes finish, quantity and condition, and removes', () => {
		let rows = burst(recognized());
		rows = setFinish(rows, 'r0', 'foil');
		rows = setQuantity(rows, 'r0', 3);
		rows = setCondition(rows, 'r0', 'SP');
		expect(rows[0]).toMatchObject({ finish: 'foil', quantity: 3, condition: 'SP' });
		expect(setQuantity(rows, 'r0', 0)[0].quantity).toBe(1);
		expect(setQuantity(rows, 'r0', 20000)[0].quantity).toBe(9999);
		expect(removeRow(rows, 'r0')).toEqual([]);
	});

	it('marks readings lost after a reload', () => {
		let rows = burst(recognized());
		rows = addReading(rows, 'p', 5);
		expect(restore(rows).map((r) => r.state)).toEqual(['lost', 'recognized']);
	});

	it('totals only the recognized rows', () => {
		let rows = burst(recognized(), recognized({ printingId: 'x', trend: null }), {
			status: 'unrecognized',
			name: null
		});
		rows = setQuantity(rows, 'r0', 2);
		rows = addReading(rows, 'p', 9);
		expect(totals(rows)).toEqual({ cards: 3, value: 3, unpriced: 1, unresolved: 2 });
	});

	it('confirms the recognized rows, oldest first', () => {
		const rows = burst(
			recognized(),
			{ status: 'unrecognized', name: null },
			recognized({ printingId: 'trc-499', lang: 'it' })
		);
		expect(confirmRows(rows)).toEqual([
			{
				oracleId: 'sol',
				printingId: 'fdc-286',
				finish: 'nonfoil',
				lang: 'en',
				condition: 'NM',
				quantity: 1
			},
			{
				oracleId: 'sol',
				printingId: 'trc-499',
				finish: 'nonfoil',
				lang: 'it',
				condition: 'NM',
				quantity: 1
			}
		]);
	});
});

describe('finishFor', () => {
	it('follows the printing', () => {
		expect(finishFor(candidate(), true)).toBe('foil');
		expect(finishFor(candidate({ finishes: ['nonfoil'] }), true)).toBe('nonfoil');
		expect(finishFor(candidate({ finishes: ['nonfoil', 'etched'] }), true)).toBe('etched');
		expect(finishFor(candidate({ finishes: ['foil'] }), false)).toBe('foil');
		expect(finishFor(candidate(), false)).toBe('nonfoil');
	});
});

describe('afterConfirm', () => {
	it('removes only what was sent, and keeps what changed or arrived meanwhile', () => {
		let rows = burst(recognized(), recognized({ printingId: 'trc-499' }));
		rows = addReading(rows, 'late', 9);
		const sent = confirmable(rows);
		expect(sent.map((r) => r.id).sort()).toEqual(['r0', 'r1']);
		// during the request: the late photo is read, a copy of r0 arrives, r1 changes condition
		rows = applyResult(rows, 'late', recognized({ printingId: 'other' }));
		rows = addReading(rows, 'dup', 10);
		rows = applyResult(rows, 'dup', recognized());
		rows = setCondition(rows, 'r1', 'SP');
		const left = afterConfirm(rows, sent);
		expect(left.map((r) => [r.id, r.quantity, r.condition])).toEqual([
			['late', 1, 'NM'],
			['r1', 1, 'SP'],
			['r0', 1, 'NM']
		]);
	});

	it('empties the rows sent unchanged', () => {
		const rows = burst(recognized());
		expect(afterConfirm(rows, confirmable(rows))).toEqual([]);
	});
});
