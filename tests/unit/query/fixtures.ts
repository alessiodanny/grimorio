import { normalize } from '#lib/query/normalize';
import type { CardFace, IndexedCard, IndexedPrinting } from '#lib/query/types';

let counter = 0;

export function makePrinting(partial: Partial<IndexedPrinting> = {}): IndexedPrinting {
	counter++;
	return {
		id: `printing-${counter}`,
		set: 'tst',
		cn: '1',
		lang: 'en',
		rarityRank: 0,
		year: 2020,
		released: '2020-01-01',
		artistNorm: null,
		eur: null,
		usd: null,
		image: null,
		promo: false,
		digital: false,
		highres: true,
		...partial
	};
}

export function makeCard(partial: Partial<IndexedCard> = {}): IndexedCard {
	counter++;
	const name = partial.name ?? 'Test Card';
	const nameNorm = partial.nameNorm ?? normalize(name);
	const typeNorm = partial.typeNorm ?? 'creature — test';
	const textNorm = partial.textNorm ?? '';
	const manaCost = partial.manaCost ?? '';
	const face: CardFace = {
		name,
		nameNorm,
		manaCost,
		typeLine: typeNorm,
		typeNorm,
		text: textNorm,
		textNorm
	};
	return {
		oracleId: `oracle-${counter}`,
		name,
		nameNorm,
		faces: [face],
		typeNorm,
		textNorm,
		manaCost,
		manaSymbols: {},
		cmc: 0,
		colorMask: 0,
		identityMask: 0,
		power: null,
		toughness: null,
		loyalty: null,
		powerRaw: null,
		toughnessRaw: null,
		keywordsNorm: [],
		legalities: {},
		layout: 'normal',
		reserved: false,
		isExtra: false,
		edhrecRank: null,
		localized: [],
		printings: [makePrinting()],
		preferred: 0,
		...partial
	};
}
