import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readCollectionFile } from '../../../src/lib/collection/formats.ts';
import type { CollectionRowInput } from '../../../src/lib/collection/types.ts';
import { nameKey } from '../../../src/lib/server/deck/names.ts';
import { resolveRows, type ResolveContext } from '../../../src/lib/server/collection/resolve.ts';
import { buildMiniIndex } from '../search/mini-index.ts';

type Json = Record<string, string>;
const read = (path: string) =>
	JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as Json[];
const allCards = read('../../fixtures/mini/all_cards.json');
const index = buildMiniIndex();
const context: ResolveContext = {
	printingsById: new Map(
		allCards.map((c) => [c.id, { set: c.set, cn: c.collector_number, lang: c.lang }])
	),
	setCodeByName: new Map(
		read('../../fixtures/mini/sets.json').map((s) => [nameKey(s.name), s.code])
	)
};
const idOf = (set: string, cn: string, lang = 'en') =>
	allCards.find((c) => c.set === set && c.collector_number === cn && c.lang === lang)!.id;

const fixture = (name: string) => {
	const file = readCollectionFile(
		readFileSync(new URL(`../../fixtures/collection/${name}`, import.meta.url), 'utf8')
	);
	if (!file.ok) throw new Error('not read');
	return file.rows;
};

const row = (over: Partial<CollectionRowInput>): CollectionRowInput => ({
	line: 2,
	quantity: 1,
	finish: 'nonfoil',
	lang: 'en',
	condition: 'NM',
	warnings: [],
	...over
});

describe('resolveRows', () => {
	for (const file of ['manabox.csv', 'dragonshield.csv']) {
		it(`finds the printings of ${file}: by Scryfall ID or set and number, with languages and finishes`, () => {
			const { items, errors, warnings } = resolveRows(index, fixture(file), context);
			expect(errors).toEqual([]);
			expect(warnings).toEqual([]);
			expect(
				items.map((i) => [i.cardName, i.printingId, i.finish, i.lang, i.condition, i.quantity])
			).toEqual([
				['Lightning Bolt', idOf('fdc', '163'), 'nonfoil', 'en', 'NM', 4],
				['Lightning Bolt', idOf('tle', '32', 'it'), 'foil', 'it', 'SP', 1],
				['Delver of Secrets // Insectile Aberration', idOf('sld', '2367'), 'foil', 'en', 'SP', 1],
				['Sol Ring', idOf('trc', '499'), 'nonfoil', 'en', 'MP', 2]
			]);
		});
	}

	it('finds a printing by the name of its set (Deckbox)', () => {
		const { items } = resolveRows(
			index,
			[row({ name: 'Lightning Bolt', setName: 'Foundations Commander', cn: '163' })],
			context
		);
		expect(items[0].printingId).toBe(idOf('fdc', '163'));
	});

	it('keeps the English printing and the row’s language when Scryfall has no printing in it', () => {
		const { items } = resolveRows(
			index,
			[row({ setCode: 'fdc', cn: '163', name: 'Lightning Bolt', lang: 'de' })],
			context
		);
		expect(items[0]).toMatchObject({ printingId: idOf('fdc', '163'), lang: 'de' });
	});

	it('takes the newest paper printing when only the name is known, with a warning', () => {
		const { items, warnings } = resolveRows(
			index,
			[row({ name: 'Counterspell', line: 7 })],
			context
		);
		const card = index.cards.find((c) => c.name === 'Counterspell')!;
		const newest = card.printings
			.filter((p) => !p.digital && !p.hidden && p.lang === 'en')
			.reduce((a, b) => (b.released > a.released ? b : a));
		expect(items[0].printingId).toBe(newest.id);
		expect(warnings).toEqual([{ line: 7, code: 'printing-guessed' }]);
	});

	it('guesses a printing that has the row’s finish', () => {
		const card = index.cards.find((c) => c.name === 'Sol Ring')!;
		for (const finish of ['nonfoil', 'foil'] as const) {
			const { items, warnings } = resolveRows(index, [row({ name: 'Sol Ring', finish })], context);
			const printing = card.printings.find((p) => p.id === items[0].printingId)!;
			expect(printing.finishes, finish).toContain(finish);
			expect(warnings.map((w) => w.code)).toEqual(['printing-guessed']);
		}
	});

	it('takes the finish the printing has, with a warning', () => {
		// fdc 163 exists only as nonfoil
		const { items, warnings } = resolveRows(
			index,
			[row({ setCode: 'fdc', cn: '163', finish: 'foil' })],
			context
		);
		expect(items[0].finish).toBe('nonfoil');
		expect(warnings).toEqual([{ line: 2, code: 'finish-unavailable' }]);
	});

	it('sums equal rows, keeps the warnings of the file and reports unknown cards', () => {
		const { items, errors, warnings } = resolveRows(
			index,
			[
				row({ line: 2, name: 'Sol Ring', setCode: 'trc', cn: '499', quantity: 2 }),
				row({ line: 3, scryfallId: idOf('trc', '499'), quantity: 3, warnings: ['condition'] }),
				row({ line: 4, name: 'Not A Card' }),
				row({ line: 5, scryfallId: '00000000-0000-4000-8000-000000000000' })
			],
			context
		);
		expect(items).toMatchObject([{ quantity: 5, line: 2 }]);
		expect(errors).toEqual([
			{ line: 4, code: 'not-found' },
			{ line: 5, code: 'not-found' }
		]);
		expect(warnings).toEqual([{ line: 3, code: 'condition' }]);
	});

	it('resolves the cards of the Moxfield list that the mini data has', () => {
		const { items, errors } = resolveRows(index, fixture('moxfield.txt'), context);
		// the mini fixture has a few of these cards only: the others are "not found", never a crash
		expect(items.length + errors.length).toBeLessThanOrEqual(100);
		expect(items.length).toBeGreaterThan(0);
		for (const item of items) expect(index.byOracleId.get(item.oracleId)).toBeDefined();
	});
});
