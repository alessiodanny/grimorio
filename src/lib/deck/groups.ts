/** Deck lists grouped as players read them (spec fase 4 §6.4): by board, then by type. */
import { BOARDS, type Board, type CardType, type DeckCardFacts, type DeckEntry } from './types.ts';

export type GroupKey = CardType | 'other';

/** The order of the groups; a card goes in the first that matches (an artifact creature is a creature). */
const GROUP_ORDER: readonly GroupKey[] = [
	'creature',
	'land',
	'planeswalker',
	'battle',
	'artifact',
	'enchantment',
	'instant',
	'sorcery',
	'other'
];
/** Shown order: lands last. */
const SHOWN_ORDER: readonly GroupKey[] = [
	'creature',
	'planeswalker',
	'battle',
	'artifact',
	'enchantment',
	'instant',
	'sorcery',
	'land',
	'other'
];

export const groupOf = (card: DeckCardFacts | null): GroupKey =>
	card ? (GROUP_ORDER.find((g) => g !== 'other' && card.types.includes(g)) ?? 'other') : 'other';

export interface BoardGroup<E extends DeckEntry> {
	board: Board;
	count: number;
	groups: Array<{ key: GroupKey; count: number; rows: E[] }>;
}

const total = (rows: DeckEntry[]) => rows.reduce((n, r) => n + r.quantity, 0);

/** Boards with rows, each with its type groups; rows by mana value, then name. */
export function groupDeck<E extends DeckEntry>(entries: E[]): BoardGroup<E>[] {
	return BOARDS.flatMap((board) => {
		const rows = entries
			.filter((e) => e.board === board)
			.sort(
				(a, b) =>
					(a.card?.cmc ?? 99) - (b.card?.cmc ?? 99) ||
					(a.card?.name ?? a.cardName).localeCompare(b.card?.name ?? b.cardName)
			);
		if (!rows.length) return [];
		const groups = SHOWN_ORDER.flatMap((key) => {
			const inGroup = rows.filter((r) => groupOf(r.card) === key);
			return inGroup.length ? [{ key, count: total(inGroup), rows: inGroup }] : [];
		});
		return [{ board, count: total(rows), groups }];
	});
}
