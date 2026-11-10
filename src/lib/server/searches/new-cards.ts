/**
 * The cards a saved search finds among the new ones (spec fase 10 §9): the same `search()` as the
 * site, on an index of the new cards only. One entry per card, in name order, with the printing the
 * results show, for the link.
 */
import type { NewCardRef } from '../db/schema.ts';
import type { SearchIndex } from '../index/build.ts';
import { search } from '../search/search.ts';
import { SEARCH_LIMITS } from '#lib/searches/limits.ts';

export type NewCard = NewCardRef;

/**
 * null when the search is empty or broken (it may have been saved with a syntax that changed).
 * `only`: the cards that count (the ones new for this search), when the index holds more.
 */
export function newCardsFor(
	index: SearchIndex,
	query: string,
	only?: ReadonlySet<string>
): { count: number; cards: NewCard[] } | null {
	if (query.trim() === '') return null;
	const found = new Map<string, NewCard>();
	for (let page = 1; ; page++) {
		const response = search(index, query, { page, cache: false });
		if (!response.ok) return null;
		for (const item of response.results)
			if (!found.has(item.oracleId) && (!only || only.has(item.oracleId)))
				found.set(item.oracleId, {
					oracleId: item.oracleId,
					name: item.name,
					set: item.set,
					cn: item.cn,
					lang: item.lang
				});
		if (!response.hasMore) break;
	}
	const cards = [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
	return { count: cards.length, cards: cards.slice(0, SEARCH_LIMITS.newCards) };
}
