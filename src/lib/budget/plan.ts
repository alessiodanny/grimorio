/**
 * The replacements that bring a deck under a spending cap (spec fase 6 §6). Pure: the page uses
 * `spendWith` to update the totals while the user chooses. Prices in euro cents.
 */

export interface PlanRow {
	/** The card (oracle id). */
	key: string;
	/** Copies to buy. */
	toBuy: number;
	/** Price of one copy. */
	price: number;
	/** Best first. */
	alternatives: Array<{ key: string; price: number; score: number }>;
}

export interface Proposal {
	/** Card → the alternative proposed for it. */
	chosen: Map<string, string>;
	/** Spending with the proposal. */
	after: number;
	/** Whether the proposal stays within the cap. */
	reached: boolean;
}

/** Spending of the replaceable cards with some of them replaced, plus `fixed` (everything else). */
export function spendWith(rows: PlanRow[], chosen: ReadonlyMap<string, string>, fixed = 0): number {
	let total = fixed;
	for (const row of rows) {
		const pick = chosen.get(row.key);
		const alt = pick === undefined ? undefined : row.alternatives.find((a) => a.key === pick);
		total += (alt ? alt.price : row.price) * row.toBuy;
	}
	return total;
}

/** How far an alternative goes from the card: never zero, so a perfect match still has a cost. */
const distance = (score: number) => 1 - score + 0.05;

/**
 * Greedy: replacements in order of saving per distance until the spending is within `cap`, each
 * with its best alternative not used by another; then the ones that are not needed go back.
 */
export function proposal(rows: PlanRow[], fixed: number, cap: number): Proposal {
	const ranked = rows
		.filter((r) => r.toBuy > 0 && r.alternatives.length)
		.map((r) => {
			const best = r.alternatives[0];
			return { row: r, ratio: ((r.price - best.price) * r.toBuy) / distance(best.score) };
		})
		.sort((a, b) => b.ratio - a.ratio || a.row.key.localeCompare(b.row.key));

	const chosen = new Map<string, string>();
	const used = new Set<string>();
	let after = spendWith(rows, chosen, fixed);
	const accepted: string[] = [];
	for (const { row } of ranked) {
		if (after <= cap) break;
		const alt = row.alternatives.find((a) => !used.has(a.key));
		if (!alt) continue;
		chosen.set(row.key, alt.key);
		used.add(alt.key);
		accepted.push(row.key);
		after -= (row.price - alt.price) * row.toBuy;
	}

	// the least convenient first: drop what the cap does not need
	if (after <= cap) {
		for (const key of accepted.reverse()) {
			const row = rows.find((r) => r.key === key)!;
			const alt = row.alternatives.find((a) => a.key === chosen.get(key))!;
			const saving = (row.price - alt.price) * row.toBuy;
			if (after + saving <= cap) {
				chosen.delete(key);
				after += saving;
			}
		}
	}
	return { chosen, after, reached: after <= cap };
}
