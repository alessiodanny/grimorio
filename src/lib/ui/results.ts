import type { ResultItem } from '#lib/server/search/search.ts';
import type { Warning } from '#lib/query/compile.ts';
import type { ParseError } from '#lib/query/ast.ts';
import type { View } from './keyboard.ts';

export type LegalStatus = 'legal' | 'not_legal' | 'restricted' | 'banned';

/** Dati dell'anteprima, calcolati dal server dall'indice (nessuna richiesta dal client). */
export interface Preview {
	/** Testo oracle (inglese), una voce per faccia. */
	faces: { name: string; typeLine: string; text: string }[];
	/** Nome, tipo e testo stampati nella lingua della stampa mostrata (se non è l'inglese). */
	printed: { lang: string; name: string; typeLine: string | null; text: string | null } | null;
	legalities: { format: string; status: LegalStatus }[];
}

export type ResultRow = ResultItem & { preview: Preview };

export type ResultsData =
	| { state: 'loading'; q: string; page: number; view: View | null }
	| { state: 'empty'; q: string; page: number; view: View | null }
	| { state: 'error'; q: string; page: number; view: View | null; error: ParseError }
	| {
			state: 'ok';
			q: string;
			page: number;
			view: View | null;
			total: number;
			hasMore: boolean;
			tookMs: number;
			warnings: Warning[];
			suggestions: string[];
			results: ResultRow[];
	  };

/** Percorso (non localizzato) della pagina carta: `/card/<set>/<cn>` più `/<lang>` se non inglese. */
export function cardPath(p: { set: string; cn: string; lang: string }): string {
	const base = `/card/${encodeURIComponent(p.set)}/${encodeURIComponent(p.cn)}`;
	return p.lang === 'en' ? base : `${base}/${encodeURIComponent(p.lang)}`;
}

/** Miniatura di una carta (Scryfall serve la stessa immagine in più misure). */
export function smallImage(normal: string): string {
	return normal.replace('/normal/', '/small/');
}

const SUPERTYPES = /\b(?:Legendary|Basic|Snow|World|Ongoing)\s+/g;

/** Tipo abbreviato per la lista: senza supertipi, faccia per faccia. */
export function shortType(typeLine: string): string {
	return typeLine
		.split(' // ')
		.map((face) => face.replace(SUPERTYPES, ''))
		.join(' // ');
}

/** Id dell'elemento DOM di una riga/scheda (per `aria-activedescendant` e per scorrere fino a lei). */
export const rowDomId = (row: { printingId: string }): string => `result-${row.printingId}`;

/** Potenza/costituzione `3/2`, o stringa vuota se la carta non le ha. */
export function powerToughness(row: { power: string | null; toughness: string | null }): string {
	return row.power === null && row.toughness === null
		? ''
		: `${row.power ?? '–'}/${row.toughness ?? '–'}`;
}
