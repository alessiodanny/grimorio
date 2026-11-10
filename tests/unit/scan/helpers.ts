import { normalize } from '#lib/query/normalize';
import type { IndexedCard, Localized } from '#lib/query/types';
import { printingKey, type SearchIndex } from '../../../src/lib/server/index/build.ts';
import { buildTrigrams } from '../../../src/lib/server/index/trigrams.ts';

/** A search index of a few cards, with the maps the scan uses. */
export function indexOf(cards: IndexedCard[]): SearchIndex {
	const byPrinting = new Map<string, IndexedCard>();
	for (const card of cards)
		for (const p of card.printings) byPrinting.set(printingKey(p.set, p.cn, p.lang), card);
	return {
		cards,
		byOracleId: new Map(cards.map((card) => [card.oracleId, card])),
		byPrinting,
		trigrams: buildTrigrams(cards.flatMap((c) => [c.name, ...c.localized.map((l) => l.name)])),
		builtAt: new Date()
	};
}

export function localized(lang: string, name: string): Localized {
	return {
		lang,
		name,
		nameNorm: normalize(name),
		typeNorm: '',
		textNorm: '',
		typeLine: null,
		text: null
	};
}
