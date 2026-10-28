/**
 * The CardTrader offers kept for the purchase optimizer (spec fase 5 §4.1): admitted offers from sellers
 * in the European Union, the cheapest of each condition band.
 */
import type { CtProduct, CtSeller } from './cardtrader-client.ts';

/** The 27 member states (ISO 3166-1 alpha-2): no customs towards Italy. */
export const EU_COUNTRIES: ReadonlySet<string> = new Set([
	'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV',
	'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE'
]); // prettier-ignore

/** CardTrader conditions (checked 2026-10-28) → the stored code, best first. */
const CONDITIONS: Readonly<Record<string, number>> = {
	Mint: 0,
	'Near Mint': 1,
	'Slightly Played': 2,
	'Moderately Played': 3,
	Played: 4,
	Poor: 5
};

export const conditionCode = (condition: string | null): number | null =>
	condition ? (CONDITIONS[condition] ?? null) : null;

/** Offers kept per printing and finish, by band of condition codes. */
const BANDS: ReadonlyArray<{ max: number; keep: number }> = [
	{ max: 1, keep: 8 }, // Mint, Near Mint
	{ max: 2, keep: 4 }, // Slightly Played
	{ max: 5, keep: 2 } // worse
];

const SMALLINT_MAX = 32_767;

export interface SelectedOffer {
	seller: CtSeller;
	condition: number;
	price: number;
	quantity: number;
}

/** The offers of one blueprint (one language and finish) worth keeping, cheapest first. */
export function selectOffers(
	products: CtProduct[],
	filter: { language: string; foil: boolean }
): SelectedOffer[] {
	const admitted: SelectedOffer[] = [];
	for (const p of products) {
		const condition = conditionCode(p.condition);
		if (
			condition === null ||
			!p.seller ||
			!EU_COUNTRIES.has(p.seller.country) ||
			p.language !== filter.language ||
			p.foil !== filter.foil ||
			p.currency !== 'EUR' ||
			p.quantity <= 0 ||
			p.signed ||
			p.altered ||
			p.graded ||
			p.onVacation
		) {
			continue;
		}
		admitted.push({
			seller: p.seller,
			condition,
			price: p.priceCents,
			quantity: Math.min(p.quantity, SMALLINT_MAX)
		});
	}
	admitted.sort((a, b) => a.price - b.price || a.seller.id - b.seller.id);
	const taken = BANDS.map(() => 0);
	return admitted.filter((o) => {
		const band = BANDS.findIndex((b) => o.condition <= b.max);
		if (taken[band] >= BANDS[band].keep) return false;
		taken[band]++;
		return true;
	});
}
