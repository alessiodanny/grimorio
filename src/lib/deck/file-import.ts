/**
 * A deck list in any of the formats other sites export (spec fase 4 §6.3): text lists (Arena, MTGO,
 * Moxfield) and the CSV of Archidekt (`quantity,name`, no header) and Deckbox (`Count,Name,Section`).
 */
import { readCollectionFile } from '#lib/collection/formats.ts';
import type { FileFormat } from '#lib/collection/types.ts';
import {
	MAX_COPIES_PER_LINE,
	parseDeckText,
	type LineError,
	type ParsedLine
} from './text-import.ts';

export function parseDeckFile(text: string): {
	format: FileFormat;
	lines: ParsedLine[];
	errors: LineError[];
} {
	const file = readCollectionFile(text);
	if (!file.ok) {
		// a CSV with columns we do not know: one error on its header, rather than a card per line
		return {
			format: 'generic',
			lines: [],
			errors: [{ line: 1, raw: file.columns.join(','), code: 'syntax' }]
		};
	}
	if (file.format === 'text') return { format: 'text', ...parseDeckText(text) };
	const lines: ParsedLine[] = [];
	const errors: LineError[] = file.errors.map((e) => ({
		line: e.line,
		raw: e.raw,
		code: e.code === 'quantity' ? 'quantity' : 'syntax'
	}));
	for (const row of file.rows) {
		// a deck list needs the name: a row with only a Scryfall ID is not one we can read here
		if (!row.name) {
			errors.push({ line: row.line, raw: row.scryfallId ?? '', code: 'syntax' });
			continue;
		}
		if (row.quantity > MAX_COPIES_PER_LINE) {
			errors.push({ line: row.line, raw: `${row.quantity} ${row.name}`, code: 'quantity' });
			continue;
		}
		lines.push({
			line: row.line,
			raw: `${row.quantity} ${row.name}`,
			board: row.board ?? 'main',
			quantity: row.quantity,
			name: row.name,
			...(row.setCode ? { set: row.setCode } : {}),
			...(row.cn ? { cn: row.cn } : {})
		});
	}
	return { format: file.format, lines, errors: errors.sort((a, b) => a.line - b.line) };
}
