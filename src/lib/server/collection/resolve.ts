/**
 * From the rows of an imported file to printings of the index (spec fase 4 §7.3). In order: the Scryfall
 * ID, then set and number, then the set's name and number, then the card's name (newest paper printing).
 * The language of the row picks the printing in that language when Scryfall has it (same set and
 * number), as the prices of phase 2 do.
 */
import type { CollectionRowInput, Condition, Finish } from '#lib/collection/types.ts';
import type { IndexedCard, IndexedPrinting } from '#lib/query/types.ts';
import { printingKey, type SearchIndex } from '../index/build.ts';
import { findCard, nameKey } from '../deck/names.ts';

export interface ResolvedItem {
	oracleId: string;
	printingId: string;
	cardName: string;
	finish: Finish;
	lang: string;
	condition: Condition;
	quantity: number;
	/** First line of the file that gave this item (equal items are summed). */
	line: number;
}

export type ResolveWarning =
	| 'lang'
	| 'condition'
	| 'finish'
	/** Only the name matched: the newest paper printing was taken. */
	| 'printing-guessed'
	/** The printing does not exist in that finish: the one it has was taken. */
	| 'finish-unavailable';

/** What the server reads from the database for the file: printings of its Scryfall IDs, names of sets. */
export interface ResolveContext {
	/** Set, number and language of each Scryfall ID of the file that exists. */
	printingsById: ReadonlyMap<string, { set: string; cn: string; lang: string }>;
	/** Set code by set name (`nameKey` of the name). */
	setCodeByName: ReadonlyMap<string, string>;
}

const MAX_QUANTITY = 9999;

function at(index: SearchIndex, set: string, cn: string, lang: string) {
	const card = index.byPrinting.get(printingKey(set, cn, lang));
	const printing = card?.printings.find((p) => p.set === set && p.cn === cn && p.lang === lang);
	return card && printing ? { card, printing } : null;
}

/** The printing in the row's language with the same set and number, else the one given. */
function inLanguage(card: IndexedCard, printing: IndexedPrinting, lang: string): IndexedPrinting {
	if (printing.lang === lang) return printing;
	return (
		card.printings.find((p) => p.set === printing.set && p.cn === printing.cn && p.lang === lang) ??
		printing
	);
}

function bySetAndNumber(index: SearchIndex, row: CollectionRowInput, set: string, cn: string) {
	const found = at(index, set, cn, row.lang) ?? at(index, set, cn, 'en');
	if (found) return found;
	// a set printed only in another language: look among the printings of the named card
	const named = row.name ? findCard(index, row.name)?.card : undefined;
	const printing = named?.printings.find((p) => p.set === set && p.cn === cn);
	return named && printing ? { card: named, printing } : null;
}

/**
 * Newest paper printing, preferring the row's finish (a plain card is not a foil-only Secret Lair) and its
 * language, when there are such printings.
 */
function newestPrinting(card: IndexedCard, lang: string, finish: Finish): IndexedPrinting {
	let pool = card.printings.filter((p) => !p.digital && !p.hidden);
	if (!pool.length) pool = card.printings;
	for (const keep of [
		(p: IndexedPrinting) => p.finishes.includes(finish),
		(p: IndexedPrinting) => p.lang === lang
	]) {
		const narrowed = pool.filter(keep);
		if (narrowed.length) pool = narrowed;
	}
	return pool.reduce((a, b) => (b.released > a.released ? b : a));
}

export function resolveRows(
	index: SearchIndex,
	rows: CollectionRowInput[],
	context: ResolveContext
): {
	items: ResolvedItem[];
	errors: Array<{ line: number; code: 'not-found' }>;
	warnings: Array<{ line: number; code: ResolveWarning }>;
} {
	const items = new Map<string, ResolvedItem>();
	const errors: Array<{ line: number; code: 'not-found' }> = [];
	const warnings: Array<{ line: number; code: ResolveWarning }> = [];

	for (const row of rows) {
		for (const code of row.warnings) warnings.push({ line: row.line, code });
		let found: { card: IndexedCard; printing: IndexedPrinting } | null = null;
		const byId = row.scryfallId ? context.printingsById.get(row.scryfallId) : undefined;
		if (byId) found = at(index, byId.set, byId.cn, byId.lang);
		if (!found && row.setCode && row.cn) found = bySetAndNumber(index, row, row.setCode, row.cn);
		if (!found && row.setName && row.cn) {
			const code = context.setCodeByName.get(nameKey(row.setName));
			if (code) found = bySetAndNumber(index, row, code, row.cn);
		}
		if (!found && row.name) {
			const named = findCard(index, row.name)?.card;
			if (named) {
				found = { card: named, printing: newestPrinting(named, row.lang, row.finish) };
				warnings.push({ line: row.line, code: 'printing-guessed' });
			}
		}
		if (!found) {
			errors.push({ line: row.line, code: 'not-found' });
			continue;
		}

		const printing = inLanguage(found.card, found.printing, row.lang);
		let finish = row.finish;
		if (printing.finishes.length && !printing.finishes.includes(finish)) {
			// foil asked for a printing that has none (or the reverse): take the one it has
			finish = printing.finishes.includes('foil') ? 'foil' : printing.finishes[0];
			warnings.push({ line: row.line, code: 'finish-unavailable' });
		}
		const key = `${printing.id}\n${finish}\n${row.lang}\n${row.condition}`;
		const same = items.get(key);
		if (same) same.quantity = Math.min(MAX_QUANTITY, same.quantity + row.quantity);
		else
			items.set(key, {
				oracleId: found.card.oracleId,
				printingId: printing.id,
				cardName: found.card.name,
				finish,
				lang: row.lang,
				condition: row.condition,
				quantity: row.quantity,
				line: row.line
			});
	}
	return { items: [...items.values()], errors, warnings };
}
