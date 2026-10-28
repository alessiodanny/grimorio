/**
 * Cards of a deck missing from the collection (spec fase 4 §7.4). Needed: main deck, commander and
 * sideboard (not the maybeboard), per card; owned: copies of any printing and finish. Basic lands are
 * never missing: nobody keeps count of them.
 */
import type { DeckCardFacts, DeckEntry } from './types.ts';

export interface MissingRow {
	oracleId: string;
	name: string;
	needed: number;
	owned: number;
	missing: number;
	/** Price of one copy (the deck's printing, else the cheapest). */
	priceCm: number | null;
	priceCt: number | null;
}

export interface Missing {
	/** Cards with at least one copy missing, by name. */
	rows: MissingRow[];
	/** Copies missing, in all. */
	copies: number;
	cm: number;
	ct: number;
	/** Missing copies without a Cardmarket price. */
	missingPrice: number;
}

export const isBasicLand = (card: DeckCardFacts) =>
	card.supertypes.includes('basic') && card.types.includes('land');

const round2 = (n: number) => Math.round(n * 100) / 100;

export function missingCards(entries: DeckEntry[], owned: Record<string, number>): Missing {
	const needed = new Map<string, { card: DeckCardFacts; needed: number }>();
	for (const { board, quantity, card } of entries) {
		if (board === 'maybe' || !card || isBasicLand(card)) continue;
		const seen = needed.get(card.oracleId);
		if (seen) seen.needed += quantity;
		else needed.set(card.oracleId, { card, needed: quantity });
	}
	const rows: MissingRow[] = [];
	let copies = 0;
	let cm = 0;
	let ct = 0;
	let missingPrice = 0;
	for (const { card, needed: count } of needed.values()) {
		const have = owned[card.oracleId] ?? 0;
		const missing = Math.max(0, count - have);
		if (missing === 0) continue;
		rows.push({
			oracleId: card.oracleId,
			name: card.name,
			needed: count,
			owned: have,
			missing,
			priceCm: card.priceCm,
			priceCt: card.priceCt
		});
		copies += missing;
		if (card.priceCm === null) missingPrice += missing;
		else cm += card.priceCm * missing;
		if (card.priceCt !== null) ct += card.priceCt * missing;
	}
	rows.sort((a, b) => a.name.localeCompare(b.name));
	return { rows, copies, cm: round2(cm), ct: round2(ct), missingPrice };
}

/** The missing copies as a plain list, to paste into the shops' carts. */
export const missingList = (missing: Missing) =>
	missing.rows.map((r) => `${r.missing} ${r.name}`).join('\n') + (missing.rows.length ? '\n' : '');
