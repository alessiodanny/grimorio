/** Limits per user (spec fase 4 §6.8): one place, so the pages and the API say the same numbers. */
export const DECK_LIMITS = {
	decksPerUser: 200,
	rowsPerDeck: 500,
	copiesPerRow: 250,
	importTextBytes: 50 * 1024,
	nameLength: 100,
	descriptionLength: 5000,
	importsPerHour: 30,
	/** Key cards of the trial hand (fase 10 §6.3). */
	keyCards: 5
} as const;
