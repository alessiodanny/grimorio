/**
 * The deck with the chosen replacements (spec fase 6 §8.3), in the browser for the live legality
 * and on the server for the deck that gets saved. Owned copies stay (main deck first, then the
 * sideboard); the copies to buy go to the alternative, in the same section.
 */
import type { LegalityProblem } from '../deck/legality.ts';
import type { Board, DeckCardFacts, DeckEntry } from '../deck/types.ts';

export interface BudgetEntry extends DeckEntry {
	oracleId: string;
	printingId: string | null;
}

const OWNED_FIRST: Board[] = ['commander', 'main', 'side', 'maybe'];

export function applySwaps(
	entries: BudgetEntry[],
	swaps: ReadonlyMap<string, DeckCardFacts>,
	owned: Readonly<Record<string, number>> | null
): BudgetEntry[] {
	const left = new Map<string, number>();
	const keep = new Map<BudgetEntry, number>();
	const ordered = [...entries].sort(
		(a, b) => OWNED_FIRST.indexOf(a.board) - OWNED_FIRST.indexOf(b.board)
	);
	for (const entry of ordered) {
		if (!left.has(entry.oracleId)) left.set(entry.oracleId, owned?.[entry.oracleId] ?? 0);
		const n = Math.min(entry.quantity, left.get(entry.oracleId)!);
		left.set(entry.oracleId, left.get(entry.oracleId)! - n);
		keep.set(entry, n);
	}

	const result: BudgetEntry[] = [];
	for (const entry of entries) {
		const to = swaps.get(entry.oracleId);
		if (!to || entry.board === 'commander' || entry.board === 'maybe') {
			result.push(entry);
			continue;
		}
		const kept = keep.get(entry)!;
		if (kept > 0) result.push({ ...entry, quantity: kept });
		if (entry.quantity > kept)
			result.push({
				board: entry.board,
				quantity: entry.quantity - kept,
				cardName: to.name,
				card: to,
				oracleId: to.oracleId,
				printingId: null
			});
	}
	return result;
}

/** What a problem is about, counts aside: fewer copies of a card with too many is not a new problem. */
const problemKey = (p: LegalityProblem) =>
	`${p.code}:${'name' in p ? p.name : 'names' in p ? p.names.join('|') : ''}`;

/** Problems of `after` that `before` did not have. */
export function newProblems(
	before: LegalityProblem[],
	after: LegalityProblem[]
): LegalityProblem[] {
	const known = new Set(before.map(problemKey));
	return after.filter((p) => !known.has(problemKey(p)));
}
