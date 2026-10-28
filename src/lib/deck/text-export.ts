/**
 * Deck lists in text (spec fase 4 §6.3). Reading an export back with `parseDeckText` gives the same deck.
 */
import type { Board, DeckEntry } from './types.ts';

export type ExportFormat = 'arena' | 'mtgo' | 'plain';
export const EXPORT_FORMATS: readonly ExportFormat[] = ['arena', 'mtgo', 'plain'];

const SECTION: Record<Board, string> = {
	commander: 'Commander',
	main: 'Deck',
	side: 'Sideboard',
	maybe: 'Maybeboard'
};

const nameOf = (e: DeckEntry) => e.card?.exportName ?? e.cardName;

/** Arena: set and number only for a chosen printing. */
function arenaLine(e: DeckEntry): string {
	const p = e.card?.printing;
	const printing =
		e.printingId && p && p.id === e.printingId ? ` (${p.set.toUpperCase()}) ${p.cn}` : '';
	return `${e.quantity} ${nameOf(e)}${printing}`;
}

const plainLine = (e: DeckEntry) => `${e.quantity} ${nameOf(e)}`;

function sections(entries: DeckEntry[], boards: Board[], line: (e: DeckEntry) => string): string[] {
	return boards.flatMap((board) => {
		const rows = entries.filter((e) => e.board === board);
		return rows.length ? [[SECTION[board], ...rows.map(line)].join('\n')] : [];
	});
}

export function exportDeck(format: ExportFormat, entries: DeckEntry[]): string {
	if (format === 'arena')
		return sections(entries, ['commander', 'main', 'side'], arenaLine).join('\n\n') + '\n';
	if (format === 'plain')
		return sections(entries, ['commander', 'main', 'side', 'maybe'], plainLine).join('\n\n') + '\n';
	// MTGO: no headers; the commander leads the main deck, a blank line before the sideboard
	const main = entries.filter((e) => e.board === 'commander' || e.board === 'main');
	const side = entries.filter((e) => e.board === 'side');
	const blocks = [main.map(plainLine).join('\n')];
	if (side.length) blocks.push(side.map(plainLine).join('\n'));
	return blocks.join('\n\n') + '\n';
}
