import { describe, expect, it } from 'vitest';
import { addGrams, gramsOf, GRAM_WORDS, mayContain } from '#lib/query/grams';

const bitsOf = (...texts: string[]) => {
	const bits = new Uint32Array(GRAM_WORDS);
	for (const t of texts) addGrams(bits, t);
	return bits;
};

describe('trigrammi per il prefiltro dei testi localizzati', () => {
	it('un testo contenuto in uno dei testi supera sempre il filtro', () => {
		const bits = bitsOf(
			'fulmine infligge 3 danni a qualsiasi bersaglio.',
			'稲妻はそれに3点のダメージを与える。'
		);
		for (const lit of ['infligge 3', 'fulmine', 'bersaglio.', '3点のダメージ', 'a q'])
			expect(mayContain(bits, gramsOf(lit)), lit).toBe(true);
	});
	it('scarta quasi sempre un testo assente', () => {
		const bits = bitsOf('fulmine infligge 3 danni a qualsiasi bersaglio.');
		expect(mayContain(bits, gramsOf('enters the battlefield'))).toBe(false);
		expect(mayContain(bits, gramsOf('draw a card'))).toBe(false);
	});
	it('nessun filtro sotto i 3 caratteri o senza bitset', () => {
		expect(gramsOf('ab')).toBeNull();
		expect(mayContain(bitsOf('xyz'), null)).toBe(true);
		expect(mayContain(undefined, gramsOf('enters'))).toBe(true);
	});
	it('i trigrammi non attraversano due testi diversi', () => {
		// "ne i" would only exist across the boundary of the two texts
		expect(mayContain(bitsOf('fulmine', 'infligge'), gramsOf('mine inf'))).toBe(false);
	});
});
