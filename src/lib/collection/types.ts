/** Collection types shared by server and browser (spec fase 4 §5.2, §7). */
import type { Board } from '#lib/deck/types.ts';

export type Finish = 'nonfoil' | 'foil' | 'etched';
export const FINISHES: readonly Finish[] = ['nonfoil', 'foil', 'etched'];

/** CardTrader's conditions: Mint, Near Mint, Slightly/Moderately Played, Played, Poor. */
export type Condition = 'M' | 'NM' | 'SP' | 'MP' | 'PL' | 'PO';
export const CONDITIONS: readonly Condition[] = ['M', 'NM', 'SP', 'MP', 'PL', 'PO'];

/** Where an imported file comes from, as far as its columns tell (only shown in the preview). */
export type FileFormat =
	| 'tapped'
	| 'manabox'
	| 'moxfield'
	| 'archidekt'
	| 'deckbox'
	| 'dragonshield'
	| 'generic'
	/** CSV without a header: `quantity,name` (Archidekt's deck export). */
	| 'headerless'
	/** A text list: `4 Lightning Bolt (M10) 146 *F*` (Moxfield, Arena, plain lists). */
	| 'text';

/** One row of an imported file, before it is matched with a card. */
export interface CollectionRowInput {
	/** Line of the file (the header is line 1 of a CSV with a header). */
	line: number;
	quantity: number;
	name?: string;
	scryfallId?: string;
	setCode?: string;
	setName?: string;
	cn?: string;
	finish: Finish;
	/** Scryfall language code (`en`, `it`, `ja`, `zhs`…). */
	lang: string;
	condition: Condition;
	/** Board of a deck list (`Section` of Deckbox, headers of a text list); the collection ignores it. */
	board?: Board;
	/** Values that were not understood and became the default. */
	warnings: Array<'lang' | 'condition' | 'finish'>;
}

export interface RowError {
	line: number;
	raw: string;
	code: 'quantity' | 'no-card' | 'syntax';
}
