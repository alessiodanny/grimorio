import { describe, expect, it } from 'vitest';
import { exportDeck, EXPORT_FORMATS } from '../../../src/lib/deck/text-export.ts';
import { parseDeckText } from '../../../src/lib/deck/text-import.ts';
import type { DeckEntry } from '../../../src/lib/deck/types.ts';
import { cardFacts } from '../../../src/lib/server/deck/facts.ts';
import { resolveNames } from '../../../src/lib/server/deck/names.ts';
import { buildMiniIndex } from '../search/mini-index.ts';

const index = buildMiniIndex();
const byName = (name: string) => index.cards.find((c) => c.name === name)!;

function row(
	board: DeckEntry['board'],
	quantity: number,
	name: string,
	printing?: { set: string }
): DeckEntry {
	const card = byName(name);
	const printingId = printing ? card.printings.find((p) => p.set === printing.set)!.id : null;
	return {
		board,
		quantity,
		cardName: card.name,
		printingId,
		card: cardFacts(index, card.oracleId, printingId)
	};
}

const deck: DeckEntry[] = [
	row('commander', 1, "Atraxa, Praetors' Voice"),
	row('main', 1, 'Sol Ring'),
	row('main', 1, 'Lightning Bolt', { set: 'fdc' }),
	row('main', 1, 'Fire // Ice'),
	row('main', 1, 'Delver of Secrets // Insectile Aberration'),
	row('main', 30, 'Forest'),
	row('side', 1, 'Counterspell'),
	row('maybe', 1, 'Black Lotus')
];

/** What survives a round trip: board, card, copies and (when exported) the printing. */
const shape = (
	entries: { board: string; quantity: number; oracleId: string; printingId?: string | null }[]
) => entries.map((e) => `${e.board} ${e.quantity} ${e.oracleId} ${e.printingId ?? '-'}`).sort();

describe('exportDeck', () => {
	it('writes Arena sections, with set and number for chosen printings only', () => {
		const fdc = byName('Lightning Bolt').printings.find((p) => p.set === 'fdc')!;
		expect(exportDeck('arena', deck)).toBe(
			[
				'Commander',
				"1 Atraxa, Praetors' Voice",
				'',
				'Deck',
				'1 Sol Ring',
				`1 Lightning Bolt (FDC) ${fdc.cn}`,
				'1 Fire // Ice',
				'1 Delver of Secrets',
				'30 Forest',
				'',
				'Sideboard',
				'1 Counterspell',
				''
			].join('\n')
		);
	});

	it('writes MTGO without headers, the commander first, a blank line before the sideboard', () => {
		expect(exportDeck('mtgo', deck)).toBe(
			[
				"1 Atraxa, Praetors' Voice",
				'1 Sol Ring',
				'1 Lightning Bolt',
				'1 Fire // Ice',
				'1 Delver of Secrets',
				'30 Forest',
				'',
				'1 Counterspell',
				''
			].join('\n')
		);
	});

	it('writes the maybeboard only in the plain list', () => {
		expect(exportDeck('plain', deck)).toContain('Maybeboard\n1 Black Lotus\n');
		expect(exportDeck('arena', deck)).not.toContain('Black Lotus');
	});

	it('reads back to the same deck', () => {
		for (const format of EXPORT_FORMATS) {
			const { lines, errors } = parseDeckText(exportDeck(format, deck));
			expect(errors, format).toEqual([]);
			const { resolved, unresolved } = resolveNames(index, lines);
			expect(unresolved, format).toEqual([]);
			let expected = deck
				.filter((e) => format === 'plain' || e.board !== 'maybe')
				.map((e) => ({
					board: format === 'mtgo' && e.board === 'commander' ? 'main' : e.board,
					quantity: e.quantity,
					oracleId: e.card!.oracleId,
					printingId: format === 'arena' ? e.printingId : null
				}));
			if (format !== 'arena') expected = expected.map((e) => ({ ...e, printingId: null }));
			expect(shape(resolved), format).toEqual(shape(expected));
		}
	});

	it('writes the saved name of cards no longer in the index', () => {
		const gone: DeckEntry = { board: 'main', quantity: 2, cardName: 'Vanished Card', card: null };
		expect(exportDeck('plain', [gone])).toBe('Deck\n2 Vanished Card\n');
	});
});
