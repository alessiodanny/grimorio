import { describe, expect, it } from 'vitest';
import { parseManaCost, parseRulesText } from '#lib/ui/mana.ts';

describe('parseManaCost', () => {
	it('colori, generico e incolore', () => {
		expect(parseManaCost('{2}{R}{C}')).toEqual([
			{ kind: 'symbol', text: '{2}', file: '2.svg' },
			{ kind: 'symbol', text: '{R}', file: 'R.svg' },
			{ kind: 'symbol', text: '{C}', file: 'C.svg' }
		]);
	});
	it('ibridi e phyrexiani', () => {
		expect(
			parseManaCost('{G/U}{2/W}{W/P}{G/U/P}').map((s) => s.kind === 'symbol' && s.file)
		).toEqual(['GU.svg', '2W.svg', 'WP.svg', 'GUP.svg']);
	});
	it('minuscole come le maiuscole', () => {
		expect(parseManaCost('{w/u}')).toEqual([{ kind: 'symbol', text: '{w/u}', file: 'WU.svg' }]);
	});
	it('simboli sconosciuti senza file', () => {
		expect(parseManaCost('{ZZ}')).toEqual([{ kind: 'symbol', text: '{ZZ}', file: null }]);
	});
	it('carte a due facce', () => {
		expect(parseManaCost('{1}{W} // {2}{U}').map((s) => s.kind)).toEqual([
			'symbol',
			'symbol',
			'sep',
			'symbol',
			'symbol'
		]);
	});
	it('vuoto, nullo o senza simboli', () => {
		expect(parseManaCost('')).toEqual([]);
		expect(parseManaCost(null)).toEqual([]);
		expect(parseManaCost('abc')).toEqual([]);
	});
});

describe('parseRulesText', () => {
	it('testo e simboli alternati', () => {
		expect(parseRulesText('{T}: Add {G}.')).toEqual([
			{ kind: 'symbol', text: '{T}', file: 'T.svg' },
			{ kind: 'text', text: ': Add ' },
			{ kind: 'symbol', text: '{G}', file: 'G.svg' },
			{ kind: 'text', text: '.' }
		]);
	});
	it('i simboli sconosciuti restano testo', () => {
		expect(parseRulesText('Pay {ZZ} or {1}')).toEqual([
			{ kind: 'text', text: 'Pay {ZZ} or ' },
			{ kind: 'symbol', text: '{1}', file: '1.svg' }
		]);
	});
	it('vuoto o nullo', () => {
		expect(parseRulesText('')).toEqual([]);
		expect(parseRulesText(undefined)).toEqual([]);
	});
});
