/**
 * Deck lists in text (spec fase 4 §6.3): MTG Arena, MTGO and plain lists, as other sites export them.
 * Only parsing: names are matched against the index on the server (`src/lib/server/deck/names.ts`).
 */
import type { Board } from './types.ts';

export const MAX_COPIES_PER_LINE = 250;

export interface ParsedLine {
	/** 1-based line number in the text. */
	line: number;
	raw: string;
	board: Board;
	quantity: number;
	name: string;
	/** Set code (lowercase) and collector number, when the line has them (Arena, Moxfield). */
	set?: string;
	cn?: string;
	/** `*F*` (foil) or `*E*` (etched) after the number, as Moxfield writes them; the collection uses it. */
	finish?: 'foil' | 'etched';
}

export interface LineError {
	line: number;
	raw: string;
	code: 'syntax' | 'quantity';
}

/** Section headers, with or without a colon or a count: "Sideboard", "SIDEBOARD:", "Deck (60)". */
const HEADERS: Array<[RegExp, Board | null]> = [
	[/^commanders?$/, 'commander'],
	[/^companions?$/, 'side'],
	[/^(deck|main|mainboard|main deck|maindeck)$/, 'main'],
	[/^(sideboard|side|side board)$/, 'side'],
	[/^(maybeboard|maybe|considering)$/, 'maybe'],
	// Arena's "About / Name …" block: skipped
	[/^about$/, null]
];

function header(line: string): { board: Board | null } | undefined {
	const key = line
		.toLowerCase()
		.replace(/:\s*$/, '')
		.replace(/\s*\(\d+\)\s*$/, '')
		.replace(/:\s*$/, '')
		.trim();
	for (const [re, board] of HEADERS) if (re.test(key)) return { board };
	return undefined;
}

// "4 Name", "4x Name", "1 Name (M10) 146", "1 Name (2X2) 12 *F*" (Moxfield: *F* foil, *E* etched), "SB: 2 Name"
const CARD_RE =
	/^(?:(\d+)\s*x?\s+)?(.+?)(?:\s+\(([A-Za-z0-9]{2,8})\)(?:\s+([^\s()*]+))?)?((?:\s+\*[A-Z]+\*)*)$/;

export function parseDeckText(text: string): { lines: ParsedLine[]; errors: LineError[] } {
	const rows = text.replace(/\r\n?/g, '\n').split('\n');
	const lines: ParsedLine[] = [];
	const errors: LineError[] = [];
	// Without any header (MTGO), the first blank line after some cards starts the sideboard.
	const hasHeaders = rows.some((r) => header(r.trim()) !== undefined);
	let board: Board | null = 'main';
	let sawCard = false;
	let blankSplit = false;

	rows.forEach((rawLine, i) => {
		const raw = rawLine.trim();
		const line = i + 1;
		if (raw === '') {
			if (!hasHeaders && sawCard && !blankSplit) {
				board = 'side';
				blankSplit = true;
			}
			return;
		}
		if (raw.startsWith('//') || raw.startsWith('#')) return;
		const h = header(raw);
		if (h) {
			board = h.board;
			return;
		}
		if (board === null) return; // inside "About"

		let rest = raw;
		let lineBoard: Board = board;
		const sb = /^SB:\s*/i.exec(rest);
		if (sb) {
			lineBoard = 'side';
			rest = rest.slice(sb[0].length);
		}
		const match = CARD_RE.exec(rest);
		// a bare "4x" is a quantity without a name, not a card called "4x"
		if (!match || !match[2].trim() || (match[1] === undefined && /^\d+x?$/i.test(match[2]))) {
			errors.push({ line, raw, code: 'syntax' });
			return;
		}
		const quantity = match[1] === undefined ? 1 : Number(match[1]);
		if (quantity < 1 || quantity > MAX_COPIES_PER_LINE) {
			errors.push({ line, raw, code: 'quantity' });
			return;
		}
		sawCard = true;
		lines.push({
			line,
			raw,
			board: lineBoard,
			quantity,
			name: match[2].trim(),
			...(match[3] ? { set: match[3].toLowerCase() } : {}),
			...(match[4] ? { cn: match[4] } : {}),
			...(/\*E\*/.test(match[5])
				? { finish: 'etched' as const }
				: /\*F\*/.test(match[5])
					? { finish: 'foil' as const }
					: {})
		});
	});
	return { lines, errors };
}
