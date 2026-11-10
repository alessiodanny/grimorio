/** Limits of the saved searches (spec fase 10 §9): one place, so the pages say the same numbers. */
export const SEARCH_LIMITS = {
	perUser: 20,
	nameLength: 60,
	queryLength: 1000,
	/** New cards listed on a search (the count goes on). */
	newCards: 20
} as const;
