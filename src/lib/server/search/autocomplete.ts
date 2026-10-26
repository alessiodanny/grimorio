import { normalize } from '../../query/normalize.ts';
import type { SearchIndex } from '../index/build.ts';

const MIN_QUERY_LENGTH = 2;
const DEFAULT_LIMIT = 10;

/** Nomi (inglesi e localizzati) che iniziano con la query, poi quelli che la contengono. Salta gli extra. */
export function autocomplete(
	index: SearchIndex,
	q: string,
	limit: number = DEFAULT_LIMIT
): { name: string; lang: string }[] {
	const term = normalize(q.trim());
	if (term.length < MIN_QUERY_LENGTH || limit <= 0) return [];

	const seen = new Set<string>();
	const prefix: { name: string; lang: string }[] = [];
	const inside: { name: string; lang: string }[] = [];
	const consider = (name: string, nameNorm: string, lang: string) => {
		const at = nameNorm.indexOf(term);
		if (at < 0 || seen.has(name)) return;
		seen.add(name);
		(at === 0 ? prefix : inside).push({ name, lang });
	};

	for (const card of index.cards) {
		if (card.isExtra) continue;
		consider(card.name, card.nameNorm, 'en');
		for (const l of card.localized) consider(l.name, l.nameNorm, l.lang);
		if (prefix.length >= limit) break;
	}
	return [...prefix, ...inside].slice(0, limit);
}
