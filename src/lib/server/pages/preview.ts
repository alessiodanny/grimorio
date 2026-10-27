import type { IndexedCard } from '#lib/query/types.ts';
import type { LegalStatus, Preview } from '#lib/ui/results.ts';

export const PREVIEW_FORMATS = [
	'standard',
	'pioneer',
	'modern',
	'legacy',
	'vintage',
	'commander',
	'pauper'
] as const;

const STATUSES = new Set<string>(['legal', 'not_legal', 'restricted', 'banned']);

/** Dati dell'anteprima di una carta nella lingua `lang` della stampa mostrata. */
export function buildPreview(card: IndexedCard, lang: string): Preview {
	const localized = lang === 'en' ? undefined : card.localized.find((l) => l.lang === lang);
	return {
		faces: card.faces.map(({ name, typeLine, text }) => ({ name, typeLine, text })),
		printed: localized
			? { lang, name: localized.name, typeLine: localized.typeLine, text: localized.text }
			: null,
		legalities: PREVIEW_FORMATS.map((format) => {
			const status = card.legalities[format];
			return { format, status: (STATUSES.has(status) ? status : 'not_legal') as LegalStatus };
		})
	};
}
