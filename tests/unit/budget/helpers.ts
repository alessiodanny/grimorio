import { normalize } from '#lib/query/normalize';
import type { IndexedCard } from '#lib/query/types';
import { makeCard, makePrinting } from '../query/fixtures.ts';

/** A card for the budget tests: English rules text, price in euro, legal in commander and modern. */
export function cardOf(
	name: string,
	{
		type = 'Instant',
		text = '',
		cmc = 2,
		price = 1 as number | null,
		identity = 0,
		rank = null as number | null,
		produced = [] as string[],
		pt = null as [string, string] | null,
		legalities = { commander: 'legal', modern: 'legal' } as Record<string, string>
	} = {}
): IndexedCard {
	return makeCard({
		oracleId: `oracle-${name}`,
		name,
		typeNorm: normalize(type),
		textNorm: normalize(text),
		cmc,
		identityMask: identity,
		edhrecRank: rank,
		producedMana: produced,
		powerRaw: pt?.[0] ?? null,
		toughnessRaw: pt?.[1] ?? null,
		legalities,
		printings: [makePrinting({ cm: price })]
	});
}
