/** Deck rows with what the deck tools know about their cards (spec fase 4 §6.5). */
import type { DeckEntry } from '#lib/deck/types.ts';
import type { DeckCardRow } from '../db/schema.ts';
import type { SearchIndex } from '../index/build.ts';
import { cardFacts } from './facts.ts';

export interface DeckRowView extends DeckEntry {
	oracleId: string;
	printingId: string | null;
	/** Key card of the trial hand (fase 10 §6.3). */
	isKey: boolean;
}

export function deckEntries(index: SearchIndex, rows: DeckCardRow[]): DeckRowView[] {
	return rows.map((row) => ({
		board: row.board,
		quantity: row.quantity,
		cardName: row.cardName,
		oracleId: row.oracleId,
		printingId: row.printingId,
		isKey: row.isKey,
		card: cardFacts(index, row.oracleId, row.printingId)
	}));
}
