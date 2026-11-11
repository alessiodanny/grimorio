import type { Op } from './ast.ts';

/** Maschera di 5 bit: W=1, U=2, B=4, R=8, G=16. */
export const W = 1,
	U = 2,
	B = 4,
	R = 8,
	G = 16;

export type ColorValue =
	{ kind: 'mask'; mask: number } | { kind: 'colorless' } | { kind: 'multicolor' };

const BIT: Record<string, number> = { W, U, B, R, G };

/** Maschera da lettere maiuscole `W`/`U`/`B`/`R`/`G`; le altre sono ignorate. */
export function maskFromLetters(letters: string[]): number {
	let mask = 0;
	for (const letter of letters) mask |= BIT[letter] ?? 0;
	return mask;
}

const NAMES: Record<string, ColorValue> = {
	// colori
	white: { kind: 'mask', mask: W },
	bianco: { kind: 'mask', mask: W },
	blue: { kind: 'mask', mask: U },
	blu: { kind: 'mask', mask: U },
	black: { kind: 'mask', mask: B },
	nero: { kind: 'mask', mask: B },
	red: { kind: 'mask', mask: R },
	rosso: { kind: 'mask', mask: R },
	green: { kind: 'mask', mask: G },
	verde: { kind: 'mask', mask: G },
	// incolore e multicolore
	c: { kind: 'colorless' },
	colorless: { kind: 'colorless' },
	incolore: { kind: 'colorless' },
	m: { kind: 'multicolor' },
	multicolor: { kind: 'multicolor' },
	multicolore: { kind: 'multicolor' },
	// gilde
	azorius: { kind: 'mask', mask: W | U },
	dimir: { kind: 'mask', mask: U | B },
	rakdos: { kind: 'mask', mask: B | R },
	gruul: { kind: 'mask', mask: R | G },
	selesnya: { kind: 'mask', mask: G | W },
	orzhov: { kind: 'mask', mask: W | B },
	izzet: { kind: 'mask', mask: U | R },
	golgari: { kind: 'mask', mask: B | G },
	boros: { kind: 'mask', mask: R | W },
	simic: { kind: 'mask', mask: G | U },
	// frazioni e cunei
	bant: { kind: 'mask', mask: G | W | U },
	esper: { kind: 'mask', mask: W | U | B },
	grixis: { kind: 'mask', mask: U | B | R },
	jund: { kind: 'mask', mask: B | R | G },
	naya: { kind: 'mask', mask: R | G | W },
	abzan: { kind: 'mask', mask: W | B | G },
	jeskai: { kind: 'mask', mask: U | R | W },
	sultai: { kind: 'mask', mask: B | G | U },
	mardu: { kind: 'mask', mask: R | W | B },
	temur: { kind: 'mask', mask: G | U | R }
};

/** Tutti i nomi di colore riconosciuti (colori, incolore, multicolore, gilde, frazioni, cunei). */
export const COLOR_NAMES: readonly string[] = Object.keys(NAMES);

/** Legge un valore di colore (senza distinguere maiuscole); null se non valido. */
export function parseColorValue(raw: string): ColorValue | null {
	const text = raw.toLowerCase();
	const named = Object.hasOwn(NAMES, text) ? NAMES[text] : undefined;
	if (named) return { ...named };
	if (text === '' || !/^[wubrg]+$/.test(text)) return null;
	return { kind: 'mask', mask: maskFromLetters([...text.toUpperCase()]) };
}

function popcount(n: number): number {
	let count = 0;
	for (let rest = n; rest; rest &= rest - 1) count++;
	return count;
}

/** `c` è la maschera della carta; `defaultColon` dice cosa significa `:` (`c:` → `>=`, `id:` → `<=`). */
export function matchColor(
	cardMask: number,
	op: Op,
	v: ColorValue,
	defaultColon: '>=' | '<='
): boolean {
	const c = cardMask;
	if (v.kind === 'colorless') {
		switch (op) {
			case ':':
			case '=':
			case '<=':
				return c === 0;
			case '!=':
			case '>':
				return c !== 0;
			case '>=':
				return true;
			case '<':
				return false;
		}
	}
	if (v.kind === 'multicolor') {
		const multi = popcount(c) >= 2;
		switch (op) {
			case ':':
			case '=':
			case '>=':
			case '<=':
			case '>':
				return multi;
			case '!=':
			case '<':
				return !multi;
		}
	}
	const m = v.mask;
	switch (op === ':' ? defaultColon : op) {
		case '>=':
			return (c & m) === m;
		case '<=':
			return (c & ~m) === 0;
		case '=':
			return c === m;
		case '!=':
			return c !== m;
		case '>':
			return (c & m) === m && c !== m;
		case '<':
			return (c & ~m) === 0 && c !== m;
	}
}
