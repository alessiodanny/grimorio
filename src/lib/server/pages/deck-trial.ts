/**
 * The deck as the trial hand plays it (spec fase 10 §6): main deck and commanders only, with what
 * each card does for the mana. Built on the server, where the rules text is; the browser gets a
 * compact `TrialDeck`.
 */
import { manaRole } from '#lib/deck/trial/mana.ts';
import { costOf } from '#lib/deck/trial/pay.ts';
import type { Cost, TrialCard, TrialDeck } from '#lib/deck/trial/types.ts';
import type { ManaColor } from '#lib/deck/types.ts';
import { deckSlug } from '../deck/ids.ts';
import { factsOf } from '../deck/facts.ts';
import type { DeckView } from '../deck/repo.ts';
import type { IndexedCard } from '#lib/query/types.ts';
import type { SearchIndex } from '../index/build.ts';

export interface TrialPage {
	deck: { id: string; name: string; slug: string };
	isOwner: boolean;
	trial: TrialDeck;
	/** Copies of the main deck the simulation plays. */
	copies: number;
	/** Copies of main deck and commanders no longer in the index: left out. */
	unknown: number;
}

const WUBRG: ManaColor[] = ['W', 'U', 'B', 'R', 'G'];

/** Layouts whose two halves are cast one at a time, each for its own cost. */
const SPLIT_LAYOUTS = new Set(['split', 'aftermath']);

/**
 * The cost the trial pays: one face, never both halves of the index's `{2}{R} // {1}{R}`. The
 * front of adventure and double-faced cards, the cheaper half of a split card.
 */
function costOfCard(card: IndexedCard, cmc: number, symbols: Record<string, number>) {
	if (card.faces.length < 2) return { cost: costOf(symbols), cmc };
	const halves = (SPLIT_LAYOUTS.has(card.layout) ? card.faces : card.faces.slice(0, 1)).map(
		(face) => costOf(face.manaSymbols)
	);
	const value = (c: Cost) => c.generic + c.pips.length;
	const cost = halves.reduce((best, c) => (value(c) < value(best) ? c : best));
	return { cost, cmc: value(cost) };
}

export function trialPage(index: SearchIndex, view: DeckView): TrialPage {
	const rows = view.cards.filter((r) => r.board === 'main' || r.board === 'commander');
	const known = rows.flatMap((row) => {
		const card = index.byOracleId.get(row.oracleId);
		return card ? [{ row, card, facts: factsOf(card, row.printingId) }] : [];
	});
	const identity = new Set(known.flatMap((k) => [...k.facts.identity]));
	const colors = WUBRG.filter((c) => identity.has(c));
	const deckColors: ManaColor[] = colors.length ? colors : ['C'];

	const toTrial = ({ row, card, facts }: (typeof known)[number]): TrialCard => ({
		oracleId: row.oracleId,
		name: facts.name,
		image: facts.image ? facts.image.replace('/normal/', '/small/') : null,
		quantity: row.quantity,
		...costOfCard(card, facts.cmc, facts.manaSymbols),
		mana: manaRole(
			{ types: facts.types, text: card.faces[0].text, producedMana: facts.producedMana },
			deckColors
		),
		// commanders count by themselves
		key: row.board === 'main' && row.isKey
	});
	const cards = known.filter((k) => k.row.board === 'main').map(toTrial);
	return {
		deck: { id: view.deck.id, name: view.deck.name, slug: deckSlug(view.deck.name) },
		isOwner: view.isOwner,
		trial: {
			cards,
			commanders: known.filter((k) => k.row.board === 'commander').map(toTrial),
			colors: deckColors
		},
		copies: cards.reduce((n, c) => n + c.quantity, 0),
		unknown: rows
			.filter((r) => !index.byOracleId.has(r.oracleId))
			.reduce((n, r) => n + r.quantity, 0)
	};
}
