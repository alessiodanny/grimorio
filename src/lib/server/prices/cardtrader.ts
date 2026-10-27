/**
 * From CardTrader offers to prices per Scryfall printing (spec fase 2 §3.2-3.3).
 * The marketplace returns the cheapest 25 offers of each blueprint: the minimum only counts copies
 * in Near Mint or better, not signed, altered or graded, so a damaged copy never becomes "the price".
 */
import type { CtBlueprint, CtProduct } from './cardtrader-client.ts';

/** Conditions admitted for the minimum. To check against real responses (plan, Task 13). */
const ADMITTED_CONDITIONS: ReadonlySet<string> = new Set(['Mint', 'Near Mint']);

/**
 * Scryfall `lang` → CardTrader `mtg_language`. The CardTrader codes for Japanese, Korean and
 * Chinese are not documented: to check against real responses (plan, Task 13).
 */
const CARDTRADER_LANG: Readonly<Record<string, string>> = {
	en: 'en',
	it: 'it',
	de: 'de',
	fr: 'fr',
	es: 'es',
	pt: 'pt',
	ja: 'jp',
	ko: 'kr',
	ru: 'ru',
	zhs: 'zh-CN',
	zht: 'zh-TW'
};
const SCRYFALL_LANG: Readonly<Record<string, string>> = Object.fromEntries(
	Object.entries(CARDTRADER_LANG).map(([scryfall, ct]) => [ct, scryfall])
);

export const toCardTraderLang = (scryfallLang: string): string | null =>
	CARDTRADER_LANG[scryfallLang] ?? null;
export const toScryfallLang = (ctLanguage: string): string | null =>
	SCRYFALL_LANG[ctLanguage] ?? null;

export interface CtMinimum {
	blueprintId: number;
	/** Scryfall language code. */
	lang: string;
	foil: boolean;
	/** Cents; null when none of the 25 offers is admitted. */
	min: number | null;
	minZero: number | null;
	/** Admitted offers among the 25. */
	count: number;
}

const isAdmitted = (p: CtProduct, language: string, foil: boolean) =>
	p.language === language &&
	p.foil === foil &&
	p.currency === 'EUR' &&
	p.quantity > 0 &&
	!p.signed &&
	!p.altered &&
	!p.graded &&
	!p.onVacation &&
	p.condition !== null &&
	ADMITTED_CONDITIONS.has(p.condition);

/** Minimum, minimum through CardTrader Zero and count of the admitted offers of one blueprint. */
export function minimaOf(
	products: CtProduct[],
	filter: { language: string; foil: boolean }
): Pick<CtMinimum, 'min' | 'minZero' | 'count'> {
	let min: number | null = null;
	let minZero: number | null = null;
	let count = 0;
	for (const p of products) {
		if (!isAdmitted(p, filter.language, filter.foil)) continue;
		count++;
		if (min === null || p.priceCents < min) min = p.priceCents;
		if (p.zero && (minZero === null || p.priceCents < minZero)) minZero = p.priceCents;
	}
	return { min, minZero, count };
}

export interface PrintingKey {
	id: string;
	set: string;
	cn: string;
	lang: string;
}

export const setCnLangKey = (set: string, cn: string, lang: string) => `${set}|${cn}|${lang}`;

export interface MappedMinima {
	rows: (CtMinimum & { printingId: string })[];
	skipped: { noScryfallId: number; unknownScryfallId: number; noPrintingInLang: number };
}

/**
 * Puts every minimum on its Scryfall printing: the blueprint's `scryfall_id` gives set and
 * collector number (whatever its language), the minimum's language picks the printing of that set,
 * number and language. Without such a printing the minimum is dropped, never moved to another language.
 */
export function mapToPrintings(
	minima: CtMinimum[],
	blueprints: Map<number, CtBlueprint>,
	printingsById: Map<string, PrintingKey>,
	printingBySetCnLang: Map<string, string>
): MappedMinima {
	const rows: MappedMinima['rows'] = [];
	const skipped = { noScryfallId: 0, unknownScryfallId: 0, noPrintingInLang: 0 };
	for (const m of minima) {
		const scryfallId = blueprints.get(m.blueprintId)?.scryfallId;
		if (!scryfallId) {
			skipped.noScryfallId++;
			continue;
		}
		const anchor = printingsById.get(scryfallId);
		if (!anchor) {
			skipped.unknownScryfallId++;
			continue;
		}
		const printingId = printingBySetCnLang.get(setCnLangKey(anchor.set, anchor.cn, m.lang));
		if (!printingId) {
			skipped.noPrintingInLang++;
			continue;
		}
		rows.push({ ...m, printingId });
	}
	return { rows, skipped };
}
