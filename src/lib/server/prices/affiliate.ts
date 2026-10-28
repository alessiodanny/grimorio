import { CARDMARKET_AFFILIATE_PARAMS, CARDTRADER_AFFILIATE_PARAMS } from '$app/env/private';

/** The affiliate params of the shop links (spec fase 2 §7.3): they end up in public links anyway. */
export const affiliateParams = (): { cardmarket?: string; cardtrader?: string } => ({
	cardmarket: CARDMARKET_AFFILIATE_PARAMS,
	cardtrader: CARDTRADER_AFFILIATE_PARAMS
});
