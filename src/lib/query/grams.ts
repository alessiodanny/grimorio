/**
 * Prefiltro a trigrammi per i testi localizzati: ogni carta ha un bitset (4096 bit) con i trigrammi
 * hashati di nomi, tipi e testi stampati. Un testo che compare in uno di essi ha tutti i suoi
 * trigrammi nel bitset, quindi `mayContain` falso esclude la carta senza scorrere i testi; vero non
 * garantisce nulla (collisioni) e la ricerca vera resta necessaria.
 */
export const GRAM_WORDS = 128;
const GRAM_MASK = GRAM_WORDS * 32 - 1;

function gramHash(text: string, i: number): number {
	let h = Math.imul(text.charCodeAt(i), 0x9e3779b1);
	h ^= Math.imul(text.charCodeAt(i + 1), 0x85ebca6b);
	h ^= Math.imul(text.charCodeAt(i + 2), 0xc2b2ae35);
	h ^= h >>> 15;
	return h & GRAM_MASK;
}

/** Aggiunge al bitset i trigrammi di `text` (già normalizzato). */
export function addGrams(bits: Uint32Array, text: string): void {
	for (let i = 0; i + 3 <= text.length; i++) {
		const h = gramHash(text, i);
		bits[h >>> 5] |= 1 << (h & 31);
	}
}

/** I trigrammi distinti di un testo da cercare, o null se è più corto di 3 caratteri. */
export function gramsOf(text: string): Int32Array | null {
	if (text.length < 3) return null;
	const grams = new Set<number>();
	for (let i = 0; i + 3 <= text.length; i++) grams.add(gramHash(text, i));
	return Int32Array.from(grams);
}

/** False solo se il testo cercato non può comparire nei testi del bitset. */
export function mayContain(bits: Uint32Array | undefined, grams: Int32Array | null): boolean {
	if (!bits || !grams) return true;
	for (let i = 0; i < grams.length; i++) {
		const h = grams[i];
		if ((bits[h >>> 5] & (1 << (h & 31))) === 0) return false;
	}
	return true;
}
