import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseDeckFile } from '../../../src/lib/deck/file-import.ts';

const fixture = (name: string) =>
	readFileSync(new URL(`../../fixtures/collection/${name}`, import.meta.url), 'utf8');

describe('parseDeckFile', () => {
	it('reads the Archidekt CSV as a main deck', () => {
		const { format, lines, errors } = parseDeckFile(fixture('archidekt.csv'));
		expect(format).toBe('headerless');
		expect(errors).toEqual([]);
		expect(lines).toHaveLength(96);
		expect(lines.every((l) => l.board === 'main')).toBe(true);
		expect(lines.find((l) => l.name === 'Snow-Covered Mountain')?.quantity).toBe(5);
	});

	it('reads the Deckbox CSV with main deck and sideboard', () => {
		const { format, lines } = parseDeckFile(fixture('deckbox.csv'));
		expect(format).toBe('deckbox');
		const count = (board: string) =>
			lines.filter((l) => l.board === board).reduce((n, l) => n + l.quantity, 0);
		expect([count('main'), count('side')]).toEqual([60, 15]);
	});

	it('keeps text lists exactly as the text import reads them', () => {
		const { format, lines } = parseDeckFile(
			"Commander\n1 Atraxa, Praetors' Voice\n\nDeck\n4 Lightning Bolt (M10) 146"
		);
		expect(format).toBe('text');
		expect(lines.map((l) => [l.board, l.name, l.set ?? null])).toEqual([
			['commander', "Atraxa, Praetors' Voice", null],
			['main', 'Lightning Bolt', 'm10']
		]);
	});

	it('uses set and number of a CSV, and reports bad rows', () => {
		const { lines, errors } = parseDeckFile(
			'Quantity,Name,Set Code,Collector Number,Section\n2,Sol Ring,TRC,499,commander\n300,Forest,,,main\n1,,,,main'
		);
		expect(lines).toEqual([
			{
				line: 2,
				raw: '2 Sol Ring',
				board: 'commander',
				quantity: 2,
				name: 'Sol Ring',
				set: 'trc',
				cn: '499'
			}
		]);
		expect(errors.map((e) => [e.line, e.code])).toEqual([
			[3, 'quantity'],
			[4, 'syntax']
		]);
	});

	it('turns a CSV with unknown columns into one error on its header', () => {
		expect(parseDeckFile('Card,Amount Owned\nSol Ring,2')).toEqual({
			format: 'generic',
			lines: [],
			errors: [{ line: 1, raw: 'Card,Amount Owned', code: 'syntax' }]
		});
	});
});
