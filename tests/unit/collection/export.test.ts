import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readCollectionFile } from '../../../src/lib/collection/formats.ts';
import { exportCollection } from '../../../src/lib/server/collection/export.ts';
import type { CollectionItemRow } from '../../../src/lib/server/collection/repo.ts';
import { resolveRows } from '../../../src/lib/server/collection/resolve.ts';
import { buildMiniIndex } from '../search/mini-index.ts';

const index = buildMiniIndex();
const allCards = JSON.parse(
	readFileSync(new URL('../../fixtures/mini/all_cards.json', import.meta.url), 'utf8')
) as Record<string, string>[];
const printing = (set: string, cn: string, lang = 'en') =>
	allCards.find((c) => c.set === set && c.collector_number === cn && c.lang === lang)!;

let id = 0;
function item(set: string, cn: string, over: Partial<CollectionItemRow> = {}): CollectionItemRow {
	const p = printing(set, cn, over.lang ?? 'en');
	return {
		id: ++id,
		userId: 'u',
		printingId: p.id,
		oracleId: p.oracle_id,
		cardName: p.name,
		finish: 'nonfoil',
		lang: 'en',
		condition: 'NM',
		quantity: 1,
		addedAt: new Date('2026-10-28T10:00:00Z'),
		updatedAt: new Date('2026-10-28T10:00:00Z'),
		...over
	};
}

const items = [
	item('fdc', '163', { quantity: 4 }),
	item('tle', '32', { lang: 'it', finish: 'foil', condition: 'SP' }),
	item('sld', '2367', { finish: 'foil', condition: 'MP' }),
	item('trc', '499', { quantity: 2, condition: 'PO' })
];

describe('exportCollection', () => {
	it('writes our columns, quoting names with commas', () => {
		const csv = exportCollection('tapped', index, items);
		expect(csv.split('\n')[0]).toBe(
			'Quantity,Name,Set code,Collector number,Finish,Language,Condition,Scryfall ID'
		);
		expect(csv).toContain(`4,Lightning Bolt,fdc,163,nonfoil,en,NM,${items[0].printingId}`);
		expect(csv).toContain(`1,Delver of Secrets // Insectile Aberration,sld,2367,foil,en,MP,`);
		expect(
			exportCollection('tapped', index, [{ ...items[0], cardName: 'Jace, the Mind Sculptor' }])
		).toContain('"Jace, the Mind Sculptor"');
	});

	it('reads back to the same collection', () => {
		const file = readCollectionFile(exportCollection('tapped', index, items));
		if (!file.ok) throw new Error('not read');
		expect(file.format).toBe('tapped');
		const byId = new Map(
			allCards.map((c) => [c.id, { set: c.set, cn: c.collector_number, lang: c.lang }])
		);
		const {
			items: back,
			errors,
			warnings
		} = resolveRows(index, file.rows, { printingsById: byId, setCodeByName: new Map() });
		expect(errors).toEqual([]);
		expect(warnings).toEqual([]);
		const shape = (
			list: Array<{
				printingId: string;
				finish: string;
				lang: string;
				condition: string;
				quantity: number;
			}>
		) =>
			list.map((i) => `${i.printingId} ${i.finish} ${i.lang} ${i.condition} ${i.quantity}`).sort();
		expect(shape(back)).toEqual(shape(items));
	});

	it('writes Moxfield’s import columns, with its names for conditions and languages', () => {
		const csv = exportCollection('moxfield', index, items).split('\n');
		expect(csv[0]).toBe(
			'Count,Tradelist Count,Name,Edition,Condition,Language,Foil,Tags,Last Modified,Collector Number,Alter,Proxy,Purchase Price'
		);
		expect(csv[2]).toBe(
			'1,0,Lightning Bolt,tle,Lightly Played,Italian,foil,,2026-10-28 10:00:00,32,False,False,'
		);
		expect(csv[4]).toBe('2,0,Sol Ring,trc,Damaged,English,,,2026-10-28 10:00:00,499,False,False,');
		// and our reader understands it too
		const file = readCollectionFile(exportCollection('moxfield', index, items));
		expect(file.ok && file.format).toBe('moxfield');
	});
});
