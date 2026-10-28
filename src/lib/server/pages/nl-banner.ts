/**
 * The box above the results of a translated phrase (spec fase 3 §8): the phrase (`ai` in the URL),
 * the query the page runs (`q`) and, if the cache still has it and the query was not edited since,
 * Claude's explanation.
 */
export interface NlBanner {
	phrase: string;
	query: string;
	explanation: string | null;
}

export async function nlBanner(
	service: {
		explanationFor(
			text: string,
			locale: 'it' | 'en'
		): Promise<{ query: string; explanation: string } | null>;
	} | null,
	phrase: string | null,
	locale: 'it' | 'en',
	query: string
): Promise<NlBanner | null> {
	const text = phrase?.trim();
	if (!text) return null;
	const cached = service ? await service.explanationFor(text, locale) : null;
	return {
		phrase: text,
		query,
		explanation: cached && cached.query === query.trim() ? cached.explanation : null
	};
}
