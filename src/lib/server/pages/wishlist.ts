/**
 * The wishlist page (spec fase 10 §8): every row with the price that triggers the alerts (the
 * CardTrader Near Mint minimum) and the Cardmarket trend as a reference; the trend sign only for
 * «this printing». A card gone from the index keeps its row, with its name and no price.
 */
import type { PriceTrend } from '#lib/prices/history.ts';
import { wishPrice } from '#lib/wishlist/rules.ts';
import { cardPath } from '#lib/ui/results.ts';
import type { SearchIndex } from '../index/build.ts';
import type { WishlistRow } from '../wishlist/repo.ts';

export interface WishlistView {
	id: number;
	name: string;
	image: string | null;
	href: string | null;
	anyPrinting: boolean;
	printing: { set: string; cn: string; lang: string } | null;
	foil: boolean;
	belowCents: number | null;
	dropPercent: number | null;
	/** EUR. */
	ct: number | null;
	cmTrend: number | null;
	trend: PriceTrend | null;
	triggered: boolean;
	triggeredAt: string | null;
	gone: boolean;
}

export function wishlistPage(index: SearchIndex, rows: WishlistRow[]): WishlistView[] {
	return rows.map((row) => {
		const card = index.byOracleId.get(row.oracleId);
		const base = {
			id: row.id,
			anyPrinting: row.printingId === null,
			foil: row.foil,
			belowCents: row.belowCents,
			dropPercent: row.dropPercent,
			triggered: row.triggered,
			triggeredAt: row.triggeredAt?.toISOString() ?? null
		};
		if (!card)
			return {
				...base,
				name: row.cardName,
				image: null,
				href: null,
				printing: null,
				ct: null,
				cmTrend: null,
				trend: null,
				gone: true
			};
		const price = wishPrice(card, row.printingId, row.foil);
		const chosen = row.printingId === null ? null : price.printing;
		const shown = price.printing ?? card.printings[card.preferred];
		return {
			...base,
			name: card.name,
			image: shown?.image ? shown.image.normal.replace('/normal/', '/small/') : null,
			href: shown ? cardPath({ set: shown.set, cn: shown.cn, lang: shown.lang }) : null,
			printing: chosen ? { set: chosen.set, cn: chosen.cn, lang: chosen.lang } : null,
			ct: price.ct,
			cmTrend: price.cmTrend,
			trend: price.trend,
			gone: false
		};
	});
}
