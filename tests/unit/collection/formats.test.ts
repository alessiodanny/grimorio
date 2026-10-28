import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readCollectionFile, type FileResult } from '../../../src/lib/collection/formats.ts';

const fixture = (name: string) =>
	readFileSync(new URL(`../../fixtures/collection/${name}`, import.meta.url), 'utf8');

function ok(result: FileResult) {
	if (!result.ok) throw new Error(`not recognized: ${result.columns.join(',')}`);
	return result;
}

/** The fields that matter, compact. */
const brief = (result: FileResult) =>
	ok(result).rows.map((r) =>
		[
			r.line,
			r.quantity,
			r.name ?? '',
			r.setCode ?? r.setName ?? '',
			r.cn ?? '',
			r.finish,
			r.lang,
			r.condition,
			r.scryfallId ? 'id' : ''
		].join(' | ')
	);

describe('readCollectionFile: the example files', () => {
	it('reads the Moxfield text list, with set, number and foil', () => {
		const result = ok(readCollectionFile(fixture('moxfield.txt')));
		expect(result.format).toBe('text');
		expect(result.rows).toHaveLength(100);
		expect(result.errors).toEqual([]);
		expect(brief(result).filter((r) => r.includes('| foil |'))).toEqual([
			'43 | 1 | Impact Tremors | fdn | 717 | foil | en | NM | ',
			"89 | 1 | Ugin's Binding | pmh3 | 76s | foil | en | NM | "
		]);
		expect(result.rows.find((r) => r.name?.startsWith('Brood Monitor'))).toMatchObject({
			setCode: 'plst',
			cn: 'BFZ-164'
		});
	});

	it('reads the Archidekt deck export, a CSV without header', () => {
		const result = ok(readCollectionFile(fixture('archidekt.csv')));
		expect(result.format).toBe('headerless');
		expect(result.rows).toHaveLength(96);
		expect(result.rows.reduce((n, r) => n + r.quantity, 0)).toBe(104);
		expect(result.rows[0]).toMatchObject({
			line: 1,
			quantity: 1,
			name: 'Abrade',
			finish: 'nonfoil',
			lang: 'en'
		});
		expect(result.rows.find((r) => r.name?.startsWith('Ishgard'))?.name).toBe(
			'Ishgard, the Holy See // Faith & Grief'
		);
	});

	it('reads the Deckbox deck export, with its sections', () => {
		const result = ok(readCollectionFile(fixture('deckbox.csv')));
		expect(result.format).toBe('deckbox');
		expect(result.rows).toHaveLength(38);
		expect(result.rows[0]).toMatchObject({
			line: 2,
			quantity: 1,
			name: 'Boseiju, Who Endures',
			board: 'main'
		});
		expect(result.rows.filter((r) => r.board === 'side').reduce((n, r) => n + r.quantity, 0)).toBe(
			15
		);
	});

	it('reads ManaBox: Scryfall ID, foil, condition and language codes', () => {
		const result = ok(readCollectionFile(fixture('manabox.csv')));
		expect(result.format).toBe('manabox');
		expect(brief(result)).toEqual([
			'2 | 4 | Lightning Bolt | fdc | 163 | nonfoil | en | NM | id',
			'3 | 1 | Lightning Bolt | tle | 32 | foil | it | SP | id',
			'4 | 1 | Delver of Secrets // Insectile Aberration | sld | 2367 | foil | en | SP | id',
			'5 | 2 | Sol Ring | trc | 499 | nonfoil | en | MP | id'
		]);
	});

	it('reads Dragon Shield: sep= line, Printing, conditions and languages in words', () => {
		const result = ok(readCollectionFile(fixture('dragonshield.csv')));
		expect(result.format).toBe('dragonshield');
		expect(brief(result)).toEqual([
			'3 | 4 | Lightning Bolt | fdc | 163 | nonfoil | en | NM | ',
			'4 | 1 | Lightning Bolt | tle | 32 | foil | it | SP | ',
			'5 | 1 | Delver of Secrets // Insectile Aberration | sld | 2367 | foil | en | SP | ',
			'6 | 2 | Sol Ring | trc | 499 | nonfoil | en | MP | '
		]);
	});
});

describe('readCollectionFile: columns and values', () => {
	it('finds the columns in any order and case', () => {
		const result = readCollectionFile(
			'LANGUAGE;card name;Qty;Set Code;COLLECTOR NUMBER\nItalian;Fulmine;3;TLE;32'
		);
		expect(brief(result)).toEqual(['2 | 3 | Fulmine | tle | 32 | nonfoil | it | NM | ']);
	});

	it('takes Edition as a set code or a set name from its value (Moxfield or Deckbox)', () => {
		const result = ok(
			readCollectionFile(
				'Count,Tradelist Count,Name,Edition,Condition,Language,Foil,Collector Number\n' +
					'1,0,Lightning Bolt,fdc,Near Mint,English,foil,163\n' +
					'1,0,Sol Ring,Star Trek Commander,Lightly Played,Japanese,etched,499'
			)
		);
		expect(result.format).toBe('moxfield');
		expect(result.rows.map((r) => [r.setCode, r.setName, r.finish, r.lang, r.condition])).toEqual([
			['fdc', undefined, 'foil', 'en', 'NM'],
			[undefined, 'Star Trek Commander', 'etched', 'ja', 'SP']
		]);
	});

	it('keeps unknown values as defaults, with a warning', () => {
		const result = ok(
			readCollectionFile('Quantity,Name,Foil,Language,Condition\n1,Sol Ring,shiny,Klingon,Pristine')
		);
		expect(result.rows[0]).toMatchObject({ finish: 'nonfoil', lang: 'en', condition: 'NM' });
		expect(result.rows[0].warnings).toEqual(['lang', 'condition', 'finish']);
		// empty values are the defaults, without a warning
		expect(ok(readCollectionFile('Quantity,Name,Foil\n1,Sol Ring,')).rows[0].warnings).toEqual([]);
	});

	it('reports rows with a bad quantity or no card, with their line', () => {
		const result = ok(
			readCollectionFile(
				'Quantity,Name,Scryfall ID\n0,Sol Ring,\n2.5,Bolt,\n1,,\n1,,fc817e07-c1f3-469f-9cf7-0945dea7400f\n10000,Bolt,'
			)
		);
		expect(result.errors.map((e) => [e.line, e.code])).toEqual([
			[2, 'quantity'],
			[3, 'quantity'],
			[4, 'no-card'],
			[6, 'quantity']
		]);
		expect(result.rows).toMatchObject([
			{ line: 5, scryfallId: 'fc817e07-c1f3-469f-9cf7-0945dea7400f' }
		]);
	});

	it('reads our own export back', () => {
		const result = ok(
			readCollectionFile(
				'Quantity,Name,Set code,Collector number,Finish,Language,Condition,Scryfall ID\n' +
					'2,Sol Ring,trc,499,foil,en,MP,fc817e07-c1f3-469f-9cf7-0945dea7400f'
			)
		);
		expect(result.format).toBe('tapped');
		expect(brief(result)).toEqual(['2 | 2 | Sol Ring | trc | 499 | foil | en | MP | id']);
	});

	it('names the columns of a CSV it cannot read', () => {
		expect(readCollectionFile('Card,Amount Owned,Notes\nSol Ring,2,x')).toEqual({
			ok: false,
			columns: ['Card', 'Amount Owned', 'Notes']
		});
	});

	it('reads plain lists and Arena lists as text', () => {
		expect(brief(readCollectionFile('Lightning Bolt\nCounterspell'))).toEqual([
			'1 | 1 | Lightning Bolt |  |  | nonfoil | en | NM | ',
			'2 | 1 | Counterspell |  |  | nonfoil | en | NM | '
		]);
		const arena = ok(
			readCollectionFile('Deck\n4 Lightning Bolt (M10) 146\n\nSideboard\n2 Duress (M21) 96')
		);
		expect(arena.format).toBe('text');
		expect(arena.rows.map((r) => [r.name, r.board])).toEqual([
			['Lightning Bolt', 'main'],
			['Duress', 'side']
		]);
	});

	it('gives nothing for an empty file', () => {
		expect(readCollectionFile('')).toEqual({ ok: true, format: 'text', rows: [], errors: [] });
	});
});
