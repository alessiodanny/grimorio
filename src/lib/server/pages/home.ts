import type { ImageRef } from '../../query/types.ts';
import type { SearchIndex } from '../index/build.ts';

export interface HomeCard {
	/** Nome inglese della carta. */
	name: string;
	set: string;
	cn: string;
	lang: string;
	image: ImageRef;
}

const TRIES = 50;

/**
 * Una carta a caso tra quelle che la ricerca mostra di norma: non extra, con la stampa preferita non
 * nascosta e con un'immagine. `random` è iniettabile per i test. `null` se non ce n'è nessuna.
 */
export function pickRandomCard(
	index: SearchIndex,
	random: () => number = Math.random
): HomeCard | null {
	const { cards } = index;
	const pick = (i: number): HomeCard | null => {
		const card = cards[i];
		const printing = card?.printings[card.preferred];
		if (!card || card.isExtra || !printing || printing.hidden || !printing.image) return null;
		return {
			name: card.name,
			set: printing.set,
			cn: printing.cn,
			lang: printing.lang,
			image: printing.image
		};
	};
	for (let i = 0; i < TRIES; i++) {
		const found = pick(Math.floor(random() * cards.length));
		if (found) return found;
	}
	// Indici piccoli o quasi tutti extra: scorre dal punto estratto fino a trovarne una.
	const start = Math.floor(random() * cards.length);
	for (let i = 0; i < cards.length; i++) {
		const found = pick((start + i) % cards.length);
		if (found) return found;
	}
	return null;
}
