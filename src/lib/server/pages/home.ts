import { searchHref } from '#lib/searches/href.ts';
import type { ImageRef } from '../../query/types.ts';
import { listSearches } from '../searches/repo.ts';
import { listItems } from '../collection/repo.ts';
import { collectionTotals } from '../collection/value.ts';
import type { Db } from '../db/client.ts';
import { deckSlug } from '../deck/ids.ts';
import { recentDecks } from '../deck/repo.ts';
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

/** What the home shows to a signed-in user (spec fase 4): recent decks and the collection at a glance. */
export interface HomeShortcuts {
	decks: Array<{ id: string; name: string; slug: string }>;
	collection: { copies: number; cm: number } | null;
	searches: Array<{ id: number; name: string; href: string; newCount: number }>;
}

export async function homeShortcuts(
	db: Db,
	index: SearchIndex | null,
	userId: string
): Promise<HomeShortcuts> {
	const [decks, items, searches] = await Promise.all([
		recentDecks(db, userId, 4),
		listItems(db, userId),
		listSearches(db, userId)
	]);
	const totals = index && items.length ? collectionTotals(index, items) : null;
	return {
		decks: decks.map((d) => ({ ...d, slug: deckSlug(d.name) })),
		collection: items.length
			? { copies: totals?.copies ?? items.reduce((n, i) => n + i.quantity, 0), cm: totals?.cm ?? 0 }
			: null,
		// fase 10 §9: the saved searches, as links to their results, under the bar
		searches: searches.map((s) => ({
			id: s.id,
			name: s.name,
			href: searchHref(s.query),
			newCount: s.newCount
		}))
	};
}
