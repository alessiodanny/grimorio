import type { Condition, Finish } from '#lib/collection/types.ts';

/**
 * What the model reads on a photo (spec fase 10 parte H §2): empty fields are null, the set and the
 * language in lowercase, the number without the slash and the set total.
 */
export interface Reading {
	name: string | null;
	set: string | null;
	number: string | null;
	lang: string | null;
	foil: boolean;
}

/** A printing the scan proposes for a row, with what the page shows and prices. */
export interface Candidate {
	oracleId: string;
	printingId: string;
	/** English name. */
	name: string;
	/** The name in the row's language, when it has one and it differs. */
	printedName: string | null;
	set: string;
	cn: string;
	/** Language of the row: the printing's, or the one read on the English printing (fase 4 rule). */
	lang: string;
	image: string | null;
	finishes: Finish[];
	/** Cardmarket trend in euros, non-foil and foil. */
	trend: number | null;
	trendFoil: number | null;
	released: string;
}

export type ScanResult =
	| { status: 'recognized'; candidate: Candidate; foil: boolean }
	| { status: 'uncertain'; candidates: Candidate[]; foil: boolean }
	/** `name` and `lang`: what was read, for the row's search by name (and the language it keeps). */
	| { status: 'unrecognized'; name: string | null; lang?: string | null };

/** A recognized row sent to `POST /api/me/scan/confirm`, oldest first. */
export interface ConfirmRow {
	oracleId: string;
	printingId: string;
	finish: Finish;
	lang: string;
	condition: Condition;
	quantity: number;
}
