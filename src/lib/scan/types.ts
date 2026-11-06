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
