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
		cm: null,
		ct: null,
		cmFoil: null,
		ctFoil: null,
		priceTrend: null,
		priceTrendFoil: null,
		trendPrice: null,
		trendPriceFoil: null,
		ctNonfoil: null,
		trendPriceNonfoil: null,
		cmProduct: null,
		finishes: ['nonfoil'],
		image: null,
		promo: false,
		digital: false,
		highres: true,
		hidden: false,
		...partial
	};
}

/** Una faccia; i campi testuali normalizzati si derivano da quelli dati. */
export function makeFace(partial: Partial<CardFace> = {}): CardFace {
	const name = partial.name ?? 'Test Card';
	const typeLine = partial.typeLine ?? 'Creature — Test';
	const text = partial.text ?? '';
	return {
		name,
		nameNorm: normalize(name),
		manaCost: '',
		typeLine,
		typeNorm: normalize(typeLine),
		text,
		textNorm: normalize(text),
		colorMask: 0,
		manaSymbols: {},
		power: null,
		toughness: null,
		loyalty: null,
		...partial
	};
}

/** Una carta; senza `faces` ne riceve una sola con i valori della carta (colori, mana, P/T). */
export function makeCard(partial: Partial<IndexedCard> = {}): IndexedCard {
	counter++;
	const name = partial.name ?? 'Test Card';
	const nameNorm = partial.nameNorm ?? normalize(name);
	const typeNorm = partial.typeNorm ?? 'creature — test';
	const textNorm = partial.textNorm ?? '';
	const manaCost = partial.manaCost ?? '';
	const card: IndexedCard = {
		oracleId: `oracle-${counter}`,
		name,
		nameNorm,
		faces: [],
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
		producedMana: [],
		localized: [],
		flavorNamesNorm: [],
		printings: [makePrinting()],
		preferred: 0,
		...partial
	};
	if (!partial.faces) {
		card.faces = [
			{
				name,
				nameNorm,
				manaCost,
				typeLine: typeNorm,
				typeNorm,
				text: textNorm,
				textNorm,
				colorMask: card.colorMask,
				manaSymbols: card.manaSymbols,
				power: card.power,
				toughness: card.toughness,
				loyalty: card.loyalty
			}
		];
	}
	return card;
}
