import { describe, expect, it } from 'vitest';
import { parseManaCost } from '#lib/ui/mana.ts';

describe('parseManaCost', () => {
	it('colori, generico e incolore', () => {
		expect(parseManaCost('{2}{R}{C}')).toEqual([
			{ kind: 'circle', fill: 'generic', text: '2' },
			{ kind: 'circle', fill: 'r', text: 'R' },
			{ kind: 'diamond', text: 'C' }
		]);
	});
	it('ibridi', () => {
		expect(parseManaCost('{G/U}{2/W}')).toEqual([
			{ kind: 'hybrid', left: 'g', right: 'u' },
			{ kind: 'hybrid', left: 'generic', right: 'w' }
		]);
	});
	it('phyrexiani', () => {
		expect(parseManaCost('{W/P}{G/U/P}')).toEqual([
			{ kind: 'circle', fill: 'w', text: 'Φ' },
			{ kind: 'hybrid', left: 'g', right: 'u' }
		]);
	});
	it('X, neve e simboli sconosciuti sono tondi grigi', () => {
		expect(parseManaCost('{X}{S}{HW}')).toEqual([
			{ kind: 'circle', fill: 'generic', text: 'X' },
			{ kind: 'circle', fill: 'generic', text: 'S' },
			{ kind: 'circle', fill: 'generic', text: 'HW' }
		]);
	});
	it('carte a due facce', () => {
		expect(parseManaCost('{1}{W} // {2}{U}').map((s) => s.kind)).toEqual([
			'circle',
			'circle',
			'sep',
			'circle',
			'circle'
		]);
	});
	it('vuoto, nullo o senza simboli', () => {
		expect(parseManaCost('')).toEqual([]);
		expect(parseManaCost(null)).toEqual([]);
		expect(parseManaCost('abc')).toEqual([]);
	});
});
