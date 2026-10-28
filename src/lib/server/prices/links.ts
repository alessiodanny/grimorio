/**
 * Links to the shops (spec fase 2 §7.3): the Cardmarket product by `idProduct`, the CardTrader
 * blueprint by id (`/cards/<id>` redirects to the localized page, checked 2026-10-27); without an id,
 * a search by name.
 * Optional affiliate params (env `*_AFFILIATE_PARAMS`) are appended as they are.
 */

export interface ShopLinks {
	cardmarket: string;
	cardtrader: string;
	/** The link carries affiliate params: `rel="sponsored"`. */
	sponsored: { cardmarket: boolean; cardtrader: boolean };
}

/** `url` with `params` (`a=1&b=2`, a leading `?` or `&` is ignored) appended; unchanged when empty. */
export function withParams(url: string, params: string | undefined): string {
	const clean = params?.trim().replace(/^[?&]+/, '');
	if (!clean) return url;
	return `${url}${url.includes('?') ? '&' : '?'}${clean}`;
}

export function shopLinks(
	p: { cardmarketId: number | null; blueprintId: number | null; name: string },
	locale: 'it' | 'en',
	affiliate: { cardmarket?: string; cardtrader?: string }
): ShopLinks {
	const name = encodeURIComponent(p.name);
	const cardmarket =
		p.cardmarketId === null
			? `https://www.cardmarket.com/${locale}/Magic/Products/Search?searchString=${name}`
			: `https://www.cardmarket.com/${locale}/Magic/Products?idProduct=${p.cardmarketId}`;
	const cardtrader =
		p.blueprintId === null
			? `https://www.cardtrader.com/search?q=${name}`
			: `https://www.cardtrader.com/cards/${p.blueprintId}`;
	return {
		cardmarket: withParams(cardmarket, affiliate.cardmarket),
		cardtrader: withParams(cardtrader, affiliate.cardtrader),
		sponsored: {
			cardmarket: !!affiliate.cardmarket?.trim(),
			cardtrader: !!affiliate.cardtrader?.trim()
		}
	};
}
