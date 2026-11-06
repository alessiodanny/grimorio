/** Limits of the wishlist (spec fase 10 §8): one place, so the pages and the API say the same numbers. */
export const WISHLIST_LIMITS = {
	items: 200,
	/** «Below X €»: up to 100,000 €. */
	belowMaxCents: 10_000_000,
	dropMin: 1,
	dropMax: 90
} as const;
