/**
 * The rules of the wishlist (spec fase 10 §8), shared by the pages, the API and the nightly check:
 * which price counts, when a threshold is met, when the alert fires and when it is armed again.
 */
import type { PriceTrend } from '../prices/history.ts';
import type { IndexedCard, IndexedPrinting } from '../query/types.ts';
import { WISHLIST_LIMITS } from './limits.ts';

export interface WishPrice {
	/** EUR, the CardTrader Near Mint minimum: the price of the alerts. */
	ct: number | null;
	/** EUR, the Cardmarket trend, as a reference. */
	cmTrend: number | null;
	/** Its 30-day trend; only for «this printing» (the cheapest printing changes from day to day). */
	trend: PriceTrend | null;
	/** The printing of the price: the chosen one, or the cheapest for «any printing». */
	printing: IndexedPrinting | null;
}

const hasFoil = (p: IndexedPrinting) =>
	p.finishes.includes('foil') || p.finishes.includes('etched');
const hasNonfoil = (p: IndexedPrinting) => p.finishes.includes('nonfoil');
// plain means plain: `ct` and `trendPrice` fall back to the foil prices, the wishlist never does
const ctOf = (p: IndexedPrinting, foil: boolean) => (foil ? p.ctFoil : p.ctNonfoil);
const trendOf = (p: IndexedPrinting, foil: boolean) =>
	foil ? p.trendPriceFoil : p.trendPriceNonfoil;
/** The 30-day sign of that finish's Cardmarket price (`priceTrend` follows the plain one when it exists). */
const signOf = (p: IndexedPrinting, foil: boolean) =>
	(foil ? p.priceTrendFoil : p.trendPriceNonfoil !== null ? p.priceTrend : null) ?? null;
/**
 * «Any printing» looks at the English paper printings only (§8), and never at those the index hides
 * (memorabilia with gold borders or square corners, tokens, playtest cards).
 */
const englishPaper = (card: IndexedCard) =>
	card.printings.filter((p) => p.lang === 'en' && !p.digital && !p.hidden);

const minBy = <T>(items: T[], value: (item: T) => number | null): T | null => {
	let best: T | null = null;
	let bestValue = Infinity;
	for (const item of items) {
		const v = value(item);
		if (v !== null && v < bestValue) [best, bestValue] = [item, v];
	}
	return best;
};

export function wishPrice(card: IndexedCard, printingId: string | null, foil: boolean): WishPrice {
	if (printingId !== null) {
		const p = card.printings.find((x) => x.id === printingId);
		if (!p) return { ct: null, cmTrend: null, trend: null, printing: null };
		return {
			ct: ctOf(p, foil),
			cmTrend: trendOf(p, foil),
			trend: signOf(p, foil),
			printing: p
		};
	}
	const english = englishPaper(card);
	const cheapest = minBy(english, (p) => ctOf(p, foil));
	if (cheapest)
		return {
			ct: ctOf(cheapest, foil),
			cmTrend: trendOf(cheapest, foil),
			trend: null,
			printing: cheapest
		};
	const reference = minBy(english, (p) => trendOf(p, foil));
	return {
		ct: null,
		cmTrend: reference ? trendOf(reference, foil) : null,
		trend: null,
		printing: reference
	};
}

/** The finishes one can wish for: those of the printing, or of the English printings for «any». */
export function foilChoices(
	card: IndexedCard,
	printingId: string | null
): { nonfoil: boolean; foil: boolean } {
	const printings =
		printingId === null ? englishPaper(card) : card.printings.filter((p) => p.id === printingId);
	return { nonfoil: printings.some(hasNonfoil), foil: printings.some(hasFoil) };
}

interface Thresholds {
	belowCents: number | null;
	dropPercent: number | null;
	baseCents: number | null;
}

/** «Below X €» (strictly) or «drops Y%» from the base: either one is enough; none, never. */
export function thresholdMet(t: Thresholds, priceCents: number): boolean {
	if (t.belowCents !== null && priceCents < t.belowCents) return true;
	return (
		t.dropPercent !== null &&
		t.baseCents !== null &&
		// in whole numbers: a drop of exactly Y% fires
		priceCents * 100 <= t.baseCents * (100 - t.dropPercent)
	);
}

/**
 * Tonight's state of a row: it fires once when the condition becomes true, and is armed again when
 * it turns false. Without a price nothing changes; the first price after a card was added without
 * one becomes the base, and the drop cannot fire on that night.
 */
export function nextAlert(
	row: Thresholds & { triggered: boolean },
	priceCents: number | null
): { triggered: boolean; fires: boolean; baseCents: number | null } {
	if (priceCents === null)
		return { triggered: row.triggered, fires: false, baseCents: row.baseCents };
	const fresh = row.baseCents === null;
	const baseCents = row.baseCents ?? priceCents;
	const met = thresholdMet({ ...row, baseCents: fresh ? null : baseCents }, priceCents);
	if (!met) return { triggered: false, fires: false, baseCents };
	return { triggered: true, fires: !row.triggered, baseCents };
}

/** «4,50» or «4.5» → 450 cents; empty → no threshold; anything else not above 0 → invalid. */
export function parseEuroCents(value: string): number | null | 'invalid' {
	const text = value.trim();
	if (text === '') return null;
	if (!/^\d+(?:[.,]\d{1,2})?$/.test(text)) return 'invalid';
	const cents = Math.round(Number(text.replace(',', '.')) * 100);
	return cents > 0 && cents <= WISHLIST_LIMITS.belowMaxCents ? cents : 'invalid';
}

/** Whole percentages from 1 to 90; empty → no threshold. */
export function parsePercent(value: string): number | null | 'invalid' {
	const text = value.trim();
	if (text === '') return null;
	if (!/^\d+$/.test(text)) return 'invalid';
	const n = Number(text);
	return n >= WISHLIST_LIMITS.dropMin && n <= WISHLIST_LIMITS.dropMax ? n : 'invalid';
}
