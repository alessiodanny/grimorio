/**
 * The rows of a scan burst (spec fase 10 parte H §3), as pure functions: every change gives a new
 * array, newest row first. The same printing, finish and language recognized again adds a copy to the
 * row already there.
 */
import type { Condition, Finish } from '#lib/collection/types.ts';
import type { Candidate, ConfirmRow, ScanResult } from './types.ts';

export type RowState = 'reading' | 'recognized' | 'uncertain' | 'unrecognized' | 'error' | 'lost';
export type RowError =
	'budget' | 'limited' | 'disabled' | 'loading' | 'invalid' | 'too-large' | 'error';

export interface ScanRow {
	id: string;
	/** Order of the shots: the confirmation goes oldest first. */
	seq: number;
	state: RowState;
	candidate: Candidate | null;
	candidates: Candidate[];
	/** Whether the model saw foil: the finish of a printing chosen later starts from it. */
	foil: boolean;
	finish: Finish;
	quantity: number;
	condition: Condition;
	lang: string;
	readName: string | null;
	error: RowError | null;
}

const MAX_COPIES = 9999;

export function finishFor(candidate: Candidate, foil: boolean): Finish {
	const has = (f: Finish) => candidate.finishes.includes(f);
	if (foil) return has('foil') ? 'foil' : has('etched') ? 'etched' : 'nonfoil';
	return has('nonfoil') ? 'nonfoil' : (candidate.finishes[0] ?? 'nonfoil');
}

const update = (rows: ScanRow[], id: string, change: (row: ScanRow) => ScanRow) =>
	rows.map((row) => (row.id === id ? change(row) : row));

/** A recognized row that repeats another one goes into it as copies. */
function merge(rows: ScanRow[], id: string): ScanRow[] {
	const row = rows.find((r) => r.id === id);
	if (!row || row.state !== 'recognized' || !row.candidate) return rows;
	const twin = rows.find(
		(r) =>
			r.id !== id &&
			r.state === 'recognized' &&
			r.candidate?.printingId === row.candidate!.printingId &&
			r.finish === row.finish &&
			r.lang === row.lang
	);
	if (!twin) return rows;
	return rows
		.filter((r) => r.id !== id)
		.map((r) =>
			r.id === twin.id ? { ...r, quantity: Math.min(MAX_COPIES, r.quantity + row.quantity) } : r
		);
}

const recognize = (row: ScanRow, candidate: Candidate, foil: boolean): ScanRow => ({
	...row,
	state: 'recognized',
	candidate,
	candidates: [],
	foil,
	finish: finishFor(candidate, foil),
	lang: candidate.lang,
	error: null
});

export function addReading(rows: ScanRow[], id: string, seq: number): ScanRow[] {
	const row: ScanRow = {
		id,
		seq,
		state: 'reading',
		candidate: null,
		candidates: [],
		foil: false,
		finish: 'nonfoil',
		quantity: 1,
		condition: 'NM',
		lang: 'en',
		readName: null,
		error: null
	};
	return [row, ...rows];
}

export function applyResult(rows: ScanRow[], id: string, result: ScanResult): ScanRow[] {
	if (result.status === 'recognized')
		return merge(
			update(rows, id, (row) => recognize(row, result.candidate, result.foil)),
			id
		);
	if (result.status === 'uncertain')
		return update(rows, id, (row) => ({
			...row,
			state: 'uncertain',
			candidate: null,
			candidates: result.candidates,
			foil: result.foil,
			lang: result.candidates[0]?.lang ?? row.lang,
			error: null
		}));
	return update(rows, id, (row) => ({
		...row,
		state: 'unrecognized',
		candidate: null,
		candidates: [],
		readName: result.name ?? row.readName,
		lang: result.lang ?? row.lang,
		error: null
	}));
}

export function applyError(rows: ScanRow[], id: string, error: RowError): ScanRow[] {
	return update(rows, id, (row) => ({ ...row, state: 'error', error }));
}

/** A printing chosen for an uncertain row, or another printing for any row. */
export function choose(rows: ScanRow[], id: string, candidate: Candidate): ScanRow[] {
	return merge(
		update(rows, id, (row) => recognize(row, candidate, row.foil)),
		id
	);
}

export const setFinish = (rows: ScanRow[], id: string, finish: Finish) =>
	merge(
		update(rows, id, (row) => ({ ...row, finish })),
		id
	);

export const setQuantity = (rows: ScanRow[], id: string, quantity: number) =>
	update(rows, id, (row) => ({
		...row,
		quantity: Math.min(MAX_COPIES, Math.max(1, Math.floor(quantity) || 1))
	}));

export const setCondition = (rows: ScanRow[], id: string, condition: Condition) =>
	update(rows, id, (row) => ({ ...row, condition }));

export const removeRow = (rows: ScanRow[], id: string) => rows.filter((row) => row.id !== id);

/** After a reload the photos are gone: a reading can never end. */
export const restore = (rows: ScanRow[]) =>
	rows.map((row) => (row.state === 'reading' ? { ...row, state: 'lost' as const } : row));

export function rowPrice(row: ScanRow): number | null {
	if (!row.candidate) return null;
	return row.finish === 'nonfoil' ? row.candidate.trend : row.candidate.trendFoil;
}

export function totals(rows: ScanRow[]): {
	cards: number;
	value: number;
	unpriced: number;
	unresolved: number;
} {
	let cards = 0;
	let value = 0;
	let unpriced = 0;
	for (const row of rows) {
		if (row.state !== 'recognized') continue;
		cards += row.quantity;
		const price = rowPrice(row);
		if (price === null) unpriced++;
		else value += price * row.quantity;
	}
	return {
		cards,
		value: Math.round(value * 100) / 100,
		unpriced,
		unresolved: rows.filter((r) => r.state !== 'recognized').length
	};
}

export function confirmRows(rows: ScanRow[]): ConfirmRow[] {
	return rows
		.filter((row) => row.state === 'recognized' && row.candidate)
		.sort((a, b) => a.seq - b.seq)
		.map((row) => ({
			oracleId: row.candidate!.oracleId,
			printingId: row.candidate!.printingId,
			finish: row.finish,
			lang: row.lang,
			condition: row.condition,
			quantity: row.quantity
		}));
}

/** The rows a confirmation sends, as they are now: a snapshot, since the burst goes on meanwhile. */
export const confirmable = (rows: ScanRow[]): ScanRow[] =>
	rows.filter((row) => row.state === 'recognized' && row.candidate).map((row) => ({ ...row }));

/**
 * The list once `sent` is saved: a row still as it was sent leaves; one that got more copies keeps
 * only the new ones; one changed otherwise (finish, language, condition, printing) stays, and so does
 * everything read during the request.
 */
export function afterConfirm(rows: ScanRow[], sent: ScanRow[]): ScanRow[] {
	const byId = new Map(sent.map((row) => [row.id, row]));
	return rows.flatMap((row) => {
		const was = byId.get(row.id);
		if (!was) return [row];
		const same =
			row.state === 'recognized' &&
			row.candidate?.printingId === was.candidate?.printingId &&
			row.finish === was.finish &&
			row.lang === was.lang &&
			row.condition === was.condition;
		if (!same) return [row];
		return row.quantity > was.quantity ? [{ ...row, quantity: row.quantity - was.quantity }] : [];
	});
}
