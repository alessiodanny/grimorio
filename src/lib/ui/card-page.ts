import type { CardPageDetail } from '#lib/server/pages/card.ts';
import type { ImageRef } from '#lib/query/types.ts';
import type { LegalStatus } from './results.ts';

/** Nomi delle rarità nell'ordine di `rarityRank` (comune 0 ... bonus 5). */
export const RARITY_KEYS = ['common', 'uncommon', 'rare', 'mythic', 'special', 'bonus'] as const;
export type RarityKey = (typeof RARITY_KEYS)[number];

/** Nome della rarità di una stampa; i valori fuori scala (Scryfall ne aggiunge di rado) contano come speciali. */
export const rarityKey = (rank: number): RarityKey => RARITY_KEYS[rank] ?? 'special';

/** I dati della pagina senza l'elenco delle stampe, che arriva già ridotto (`printingRows`). */
export type CardView = Omit<CardPageDetail, 'printings'>;

const hasPrinted = (d: CardView) => d.printing.lang !== 'en';

/** Nome nella lingua della stampa, se Scryfall ne ha uno; altrimenti il nome inglese. */
export function displayName(d: CardView): string {
	return (hasPrinted(d) && d.printing.printedName) || d.name;
}

/** Riga dei tipi nella lingua della stampa (facce unite da ` // `), altrimenti quella inglese. */
export function displayType(d: CardView): string {
	return (hasPrinted(d) && d.printing.printedTypeLine) || d.typeLine;
}

/** Testo nella lingua della stampa (facce separate da una riga `//`), altrimenti l'oracle inglese. */
export function displayText(d: CardView): string {
	const printed = hasPrinted(d) ? d.printing.printedText : null;
	return printed || d.faces.map((f) => f.text).join('\n//\n');
}

export interface FaceView {
	oracle: { name: string; manaCost: string; typeLine: string; text: string };
	/** Nome, tipo e testo stampati di questa faccia, per le stampe non inglesi che ne hanno. */
	printed: { name: string | null; typeLine: string | null; text: string | null } | null;
}

/** Divide un campo stampato in una parte per faccia; se non combacia, tutto sulla prima. */
function splitPrinted(value: string | null, separator: string, count: number): (string | null)[] {
	if (!value) return Array<string | null>(count).fill(null);
	const parts = value.split(separator);
	if (parts.length === count) return parts;
	return [value, ...Array<string | null>(count - 1).fill(null)];
}

/** Le facce della carta con il testo oracle inglese e, per le stampe non inglesi, il testo stampato accanto. */
export function faceViews(d: CardView): FaceView[] {
	const { printedName, printedTypeLine, printedText } = d.printing;
	const printed = hasPrinted(d) && (printedName || printedTypeLine || printedText);
	const count = d.faces.length;
	const names = splitPrinted(printedName, ' // ', count);
	const types = splitPrinted(printedTypeLine, ' // ', count);
	const texts = splitPrinted(printedText, '\n//\n', count);
	return d.faces.map((face, i) => ({
		oracle: face,
		printed: printed ? { name: names[i], typeLine: types[i], text: texts[i] } : null
	}));
}

const STATUSES: readonly string[] = ['legal', 'not_legal', 'restricted', 'banned'];
/** I formati che interessano di più vengono per primi; gli altri in ordine alfabetico. */
const FIRST_FORMATS = [
	'standard',
	'pioneer',
	'modern',
	'legacy',
	'vintage',
	'commander',
	'pauper'
] as const;

export function legalityRows(
	legalities: Record<string, string>
): { format: string; status: LegalStatus }[] {
	const rank = (format: string) => {
		const i = FIRST_FORMATS.indexOf(format as (typeof FIRST_FORMATS)[number]);
		return i < 0 ? FIRST_FORMATS.length : i;
	};
	return Object.entries(legalities)
		.map(([format, status]) => ({
			format,
			status: (STATUSES.includes(status) ? status : 'not_legal') as LegalStatus
		}))
		.sort((a, b) => rank(a.format) - rank(b.format) || a.format.localeCompare(b.format));
}

/** Link a Scryfall; quelli ai negozi li costruisce il server (`shopLinks`, con l'affiliazione). */
export function externalLinks(d: CardView) {
	return { scryfall: d.printing.scryfallUri };
}

/** Colori del bollino di legalità; il significato sta sempre anche nel testo. */
export const LEGAL_CLASS: Record<LegalStatus, string> = {
	legal: 'border-[#4f7a3a] text-[#a8d08d]',
	restricted: 'border-[#b08a2e] text-[#e5c07b]',
	banned: 'border-[#a24848] text-[#ff8a80]',
	not_legal: 'border-border text-text-2'
};

/** Massimo di righe nella tabella delle stampe. */
export const PRINTING_ROWS_LIMIT = 100;

export interface PrintingRow {
	id: string;
	set: string;
	cn: string;
	lang: string;
	rarityRank: number;
	released: string;
	eur: number | null;
	usd: number | null;
	cm: number | null;
	ct: number | null;
	/** Immagine normale del fronte (miniatura e anteprima della tabella). */
	image: string | null;
}

/** Una stampa come arriva dal server, con l'immagine intera. */
export type PrintingSource = Omit<PrintingRow, 'image'> & { image: ImageRef | null };

/**
 * Righe della tabella delle stampe: la stampa mostrata per prima, poi le altre nell'ordine ricevuto
 * (dalla più recente), al massimo `limit`, con i soli campi usati dalla tabella. `total` è il numero
 * di stampe della carta.
 */
export function printingRows(
	printings: readonly PrintingSource[],
	currentId: string,
	limit: number = PRINTING_ROWS_LIMIT
): { rows: PrintingRow[]; total: number } {
	const current = printings.find((p) => p.id === currentId);
	const ordered = current ? [current, ...printings.filter((p) => p !== current)] : printings;
	const rows = ordered
		.slice(0, limit)
		.map(({ id, set, cn, lang, rarityRank, released, eur, usd, cm, ct, image }) => ({
			id,
			set,
			cn,
			lang,
			rarityRank,
			released,
			eur,
			usd,
			cm,
			ct,
			image: image?.normal ?? null
		}));
	return { rows, total: printings.length };
}

/** Percorso (non localizzato) della ricerca che elenca tutte le stampe di una carta, dalla più recente. */
export function allPrintingsPath(englishName: string): string {
	const q = `!"${englishName.replace(/[\\"]/g, '\\$&')}" unique:prints order:released dir:desc`;
	return `/search?${new URLSearchParams({ q })}`;
}
