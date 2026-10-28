import { describe, expect, it } from 'vitest';
import { parseDeckText } from '../../../src/lib/deck/text-import.ts';

const brief = (text: string) =>
	parseDeckText(text).lines.map((l) => [l.board, l.quantity, l.name, l.set ?? null, l.cn ?? null]);

describe('parseDeckText', () => {
	it('reads an MTG Arena export, with the About block, commander and sideboard', () => {
		const text = [
			'About',
			'Name Atraxa Superfriends',
			'',
			'Commander',
			"1 Atraxa, Praetors' Voice (2X2) 190",
			'',
			'Deck',
			'1 Sol Ring (C21) 263',
			'4 Forest (ZNR) 381',
			'',
			'Sideboard',
			'2 Duress (M21) 96'
		].join('\n');
		expect(brief(text)).toEqual([
			['commander', 1, "Atraxa, Praetors' Voice", '2x2', '190'],
			['main', 1, 'Sol Ring', 'c21', '263'],
			['main', 4, 'Forest', 'znr', '381'],
			['side', 2, 'Duress', 'm21', '96']
		]);
	});

	it('reads an MTGO list: a blank line starts the sideboard', () => {
		const text = '4 Lightning Bolt\n20 Mountain\n\n3 Smash to Smithereens\r\n1 Pyroblast\n';
		expect(brief(text)).toEqual([
			['main', 4, 'Lightning Bolt', null, null],
			['main', 20, 'Mountain', null, null],
			['side', 3, 'Smash to Smithereens', null, null],
			['side', 1, 'Pyroblast', null, null]
		]);
	});

	it('reads lists with headers in any case, counts, colons, "x" and SB: prefixes', () => {
		const text = [
			'// Burn by someone',
			'# a comment',
			'MAINBOARD (8):',
			'4x Lightning Bolt',
			'Fireblast',
			'',
			'',
			'SIDEBOARD:',
			'2 Smash to Smithereens',
			'Maybeboard',
			'1 Skullcrack',
			'Deck',
			'SB: 1 Pyroblast',
			'1 Lightning Bolt (2X2) 117 *F*'
		].join('\n');
		expect(brief(text)).toEqual([
			['main', 4, 'Lightning Bolt', null, null],
			['main', 1, 'Fireblast', null, null],
			['side', 2, 'Smash to Smithereens', null, null],
			['maybe', 1, 'Skullcrack', null, null],
			['side', 1, 'Pyroblast', null, null],
			['main', 1, 'Lightning Bolt', '2x2', '117']
		]);
	});

	it('reads the foil and etched markers of Moxfield', () => {
		const { lines } = parseDeckText(
			"1 Impact Tremors (FDN) 717 *F*\n1 Sol Ring (CMM) 400 *E*\n1 Ugin's Binding (PMH3) 76s *F*\n1 Brood Monitor (PLST) BFZ-164"
		);
		expect(lines.map((l) => [l.name, l.set, l.cn, l.finish ?? null])).toEqual([
			['Impact Tremors', 'fdn', '717', 'foil'],
			['Sol Ring', 'cmm', '400', 'etched'],
			["Ugin's Binding", 'pmh3', '76s', 'foil'],
			['Brood Monitor', 'plst', 'BFZ-164', null]
		]);
	});

	it('puts the companion in the sideboard', () => {
		expect(brief('Companion\n1 Lurrus of the Dream-Den\nDeck\n4 Ornithopter')).toEqual([
			['side', 1, 'Lurrus of the Dream-Den', null, null],
			['main', 4, 'Ornithopter', null, null]
		]);
	});

	it('reports wrong quantities and empty lines with their number', () => {
		const { lines, errors } = parseDeckText(
			'4 Lightning Bolt\n0 Shock\n251 Relentless Rats\nSB:\n4x '
		);
		expect(lines).toHaveLength(1);
		expect(errors).toEqual([
			{ line: 2, raw: '0 Shock', code: 'quantity' },
			{ line: 3, raw: '251 Relentless Rats', code: 'quantity' },
			{ line: 4, raw: 'SB:', code: 'syntax' },
			{ line: 5, raw: '4x', code: 'syntax' }
		]);
	});

	it('keeps names with punctuation and split cards as written', () => {
		expect(brief('1 Fire // Ice\n1 Borrowing 100,000 Arrows\n1 Jace, the Mind Sculptor')).toEqual([
			['main', 1, 'Fire // Ice', null, null],
			['main', 1, 'Borrowing 100,000 Arrows', null, null],
			['main', 1, 'Jace, the Mind Sculptor', null, null]
		]);
	});
});
