import { describe, expect, it } from 'vitest';
import { parseCsv } from '../../../src/lib/collection/csv.ts';

describe('parseCsv', () => {
	it('reads a plain file with a header', () => {
		expect(parseCsv('Name,Quantity\nLightning Bolt,4\nForest,20\n')).toEqual({
			header: ['Name', 'Quantity'],
			rows: [
				['Lightning Bolt', '4'],
				['Forest', '20']
			],
			lines: [2, 3]
		});
	});

	it('handles quotes, doubled quotes, delimiters and line breaks inside fields', () => {
		const text =
			'Name,Notes,Qty\r\n"Jace, the Mind Sculptor","He said ""hi""",1\r\n"Fire // Ice","two\nlines",2\r\n';
		const csv = parseCsv(text);
		expect(csv.rows).toEqual([
			['Jace, the Mind Sculptor', 'He said "hi"', '1'],
			['Fire // Ice', 'two\nlines', '2']
		]);
		expect(csv.lines).toEqual([2, 3]);
	});

	it('drops a BOM and Excel’s sep= line, counting lines of the file', () => {
		const csv = parseCsv('\uFEFFsep=,\nFolder Name,Quantity,Card Name\nMain,1,Sol Ring\n');
		expect(csv.header).toEqual(['Folder Name', 'Quantity', 'Card Name']);
		expect(csv.rows).toEqual([['Main', '1', 'Sol Ring']]);
		expect(csv.lines).toEqual([3]);
	});

	it('uses the delimiter of sep= or the one that splits the header most', () => {
		expect(parseCsv('sep=;\nName;Qty\nBolt;4').rows).toEqual([['Bolt', '4']]);
		expect(parseCsv('Name;Qty;Set\nBolt;4;M10').rows).toEqual([['Bolt', '4', 'M10']]);
		expect(parseCsv('Name\tQty\nBolt\t4').rows).toEqual([['Bolt', '4']]);
		// a comma inside a quoted header does not count
		expect(parseCsv('"A,B";C;D\n1;2;3').header).toEqual(['A,B', 'C', 'D']);
	});

	it('skips blank rows, pads short ones, keeps a last row without newline', () => {
		const csv = parseCsv('Name,Qty,Set\n\nBolt,4\n , , \nForest,20,M10');
		expect(csv.rows).toEqual([
			['Bolt', '4', ''],
			['Forest', '20', 'M10']
		]);
		expect(csv.lines).toEqual([3, 5]);
	});

	it('trims the header but keeps the fields as written', () => {
		expect(parseCsv(' Name , Qty \n Bolt ,4').header).toEqual(['Name', 'Qty']);
		expect(parseCsv(' Name , Qty \n Bolt ,4').rows).toEqual([[' Bolt ', '4']]);
	});

	it('gives nothing for an empty file', () => {
		expect(parseCsv('')).toEqual({ header: [], rows: [], lines: [] });
		expect(parseCsv('\uFEFF\n\n')).toEqual({ header: [], rows: [], lines: [] });
	});
});
