/**
 * Value of the collection (spec fase 4 §7.2): the price of the printing in the row's finish, Cardmarket
 * (its trend since fase 10 §5) and CardTrader. Conditions do not change it: the price guides of phase 2 do not tell them apart.
 */
import type { PriceTrend } from '#lib/prices/history.ts';
import type { IndexedPrinting } from '#lib/query/types.ts';
import type { SearchIndex } from '../index/build.ts';
import type { CollectionItemRow, ItemKey } from './repo.ts';

export interface ItemValue {
	cm: number | null;
	ct: number | null;
	/** 30-day trend of `cm` (fase 10 §4): the foil one for foil and etched rows. */
	trend: PriceTrend | null;
}

const foilish = (finish: ItemKey['finish']) => finish !== 'nonfoil';

/** Price of one copy. Without a CardTrader price in the row's printing, the lowest of the same set and number. */
export function itemValue(index: SearchIndex, item: ItemKey & { oracleId: string }): ItemValue {
	const card = index.byOracleId.get(item.oracleId);
	const printing = card?.printings.find((p) => p.id === item.printingId);
	if (!card || !printing) return { cm: null, ct: null, trend: null };
	const price = (p: IndexedPrinting) =>
		foilish(item.finish) ? { cm: p.trendPriceFoil, ct: p.ctFoil } : { cm: p.trendPrice, ct: p.ct };
	const own = price(printing);
	let ct = own.ct;
	if (ct === null) {
		const others = card.printings
			.filter((p) => p.set === printing.set && p.cn === printing.cn)
			.map((p) => price(p).ct)
			.filter((v): v is number => v !== null);
		if (others.length) ct = Math.min(...others);
	}
	const trend = foilish(item.finish) ? printing.priceTrendFoil : printing.priceTrend;
	return { cm: own.cm, ct, trend };
}

export interface CollectionTotals {
	copies: number;
	/** Different cards (oracle). */
	cards: number;
	cm: number;
	ct: number;
	/** Copies without a Cardmarket price. */
	missingPrice: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function collectionTotals(
	index: SearchIndex,
	items: Pick<
		CollectionItemRow,
		'oracleId' | 'printingId' | 'finish' | 'lang' | 'condition' | 'quantity'
	>[]
): CollectionTotals {
	let copies = 0;
	let cm = 0;
	let ct = 0;
	let missingPrice = 0;
	const cards = new Set<string>();
	for (const item of items) {
		copies += item.quantity;
		cards.add(item.oracleId);
		const value = itemValue(index, item);
		if (value.cm === null) missingPrice += item.quantity;
		else cm += value.cm * item.quantity;
		if (value.ct !== null) ct += value.ct * item.quantity;
	}
	return { copies, cards: cards.size, cm: round2(cm), ct: round2(ct), missingPrice };
}
