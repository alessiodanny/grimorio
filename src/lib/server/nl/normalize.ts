/**
 * Cache key of a phrase (spec fase 3 §5.2): lowercase, single spaces, ASCII quotes and apostrophes.
 * Accents stay: "città" and "citta" may be different requests.
 */
export function normalizePhrase(text: string): string {
	return text
		.normalize('NFC')
		.replace(/[‘’‚′]/g, "'")
		.replace(/[“”„″]/g, '"')
		.replace(/\s+/g, ' ')
		.trim()
		.toLowerCase();
}
