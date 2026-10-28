/** Limits of the collection (spec fase 4 §7.5). */
export const COLLECTION_LIMITS = {
	rowsPerUser: 100_000,
	fileBytes: 10 * 1024 * 1024,
	copiesPerRow: 9999
} as const;
