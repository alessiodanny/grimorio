import { describe, expect, it } from 'vitest';
import { parse } from '#lib/query/parser';
import { ACCENTS, accentFor, type AccentKey } from '#lib/ui/accent';

function accentOf(query: string): AccentKey {
	const result = parse(query);
	if (!result.ok) throw new Error(`query non valida: ${query}`);
	return accentFor(result.ast);
}

/** Luminanza relativa WCAG 2.x di un colore `#rrggbb`. */
function luminance(hex: string): number {
	const [r, g, b] = [1, 3, 5].map((i) => {
		const c = parseInt(hex.slice(i, i + 2), 16) / 255;
		return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
	const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (hi + 0.05) / (lo + 0.05);
}

describe('accentFor', () => {
	it('null → neutral', () => {
		expect(accentFor(null)).toBe('neutral');
	});

	it.each([
		['c:r', 'r'],
		['c:w', 'w'],
		['c:ub', 'ub'],
		['c:bu', 'ub'],
		['id:azorius', 'wu'],
		['identity:izzet', 'ur'],
		['color:simic', 'gu'],
		['c:rgw', 'gold'],
		['c:bant', 'gold'],
		['c:m', 'gold'],
		['c:c', 'colorless'],
		['c:colorless', 'colorless']
	])('%s → %s', (query, expected) => {
		expect(accentOf(query)).toBe(expected);
	});

	it('le 10 gilde usano la chiave della tabella', () => {
		const guilds: Record<string, AccentKey> = {
			azorius: 'wu',
			dimir: 'ub',
			rakdos: 'br',
			gruul: 'rg',
			selesnya: 'gw',
			orzhov: 'wb',
			izzet: 'ur',
			golgari: 'bg',
			boros: 'rw',
			simic: 'gu'
		};
		for (const [name, key] of Object.entries(guilds)) expect(accentOf(`c:${name}`)).toBe(key);
	});

	it('i termini non di colore non contano', () => {
		expect(accentOf('t:elf c:g')).toBe('g');
		expect(accentOf('t:elf')).toBe('neutral');
		expect(accentOf('o:flying')).toBe('neutral');
	});

	it('lo stesso valore ripetuto resta un solo accento', () => {
		expect(accentOf('c:r c:r')).toBe('r');
		expect(accentOf('c:r id:r')).toBe('r');
	});

	it('valori di colore distinti → neutral', () => {
		expect(accentOf('c:r or c:u')).toBe('neutral');
		expect(accentOf('c:r id:u')).toBe('neutral');
	});

	it('termini negati ignorati', () => {
		expect(accentOf('-c:r')).toBe('neutral');
		expect(accentOf('-(c:r)')).toBe('neutral');
		expect(accentOf('c:g -c:r')).toBe('g');
	});

	it('valori di colore non validi ignorati', () => {
		expect(accentOf('c:xyz')).toBe('neutral');
		expect(accentOf('c:xyz c:u')).toBe('u');
	});

	it('operatori diversi da : contano allo stesso modo', () => {
		expect(accentOf('c>=r')).toBe('r');
	});
});

describe('ACCENTS', () => {
	it('ha tutte le 18 chiavi con esadecimale #rrggbb', () => {
		expect(Object.keys(ACCENTS)).toHaveLength(18);
		for (const hex of Object.values(ACCENTS)) expect(hex).toMatch(/^#[0-9A-F]{6}$/i);
	});

	it.each(Object.entries(ACCENTS))('%s (%s) ha contrasto ≥ 3:1 su #141417', (_key, hex) => {
		expect(contrast(hex, '#141417')).toBeGreaterThanOrEqual(3);
	});
});
