import { describe, expect, it } from 'vitest';
import { B, G, maskFromLetters, matchColor, parseColorValue, R, U, W } from '#lib/query/colors';
import type { Op } from '#lib/query/ast';

const mask = (raw: string) => {
	const v = parseColorValue(raw);
	if (!v || v.kind !== 'mask') throw new Error(`non è una maschera: ${raw}`);
	return v.mask;
};

describe('costanti e maskFromLetters', () => {
	it('usa i bit W=1, U=2, B=4, R=8, G=16', () => {
		expect([W, U, B, R, G]).toEqual([1, 2, 4, 8, 16]);
	});

	it('combina le lettere in una maschera', () => {
		expect(maskFromLetters(['R', 'G'])).toBe(24);
		expect(maskFromLetters([])).toBe(0);
		expect(maskFromLetters(['W', 'U', 'B', 'R', 'G'])).toBe(31);
	});
});

describe('parseColorValue', () => {
	it('legge le lettere wubrg in qualsiasi ordine e con maiuscole', () => {
		expect(parseColorValue('rg')).toEqual({ kind: 'mask', mask: R | G });
		expect(parseColorValue('GR')).toEqual({ kind: 'mask', mask: R | G });
		expect(parseColorValue('WuBrG')).toEqual({ kind: 'mask', mask: 31 });
		expect(parseColorValue('w')).toEqual({ kind: 'mask', mask: W });
		expect(parseColorValue('rr')).toEqual({ kind: 'mask', mask: R });
	});

	it('legge i nomi inglesi e italiani dei colori', () => {
		expect(mask('red')).toBe(R);
		expect(mask('rosso')).toBe(R);
		expect(mask('blue')).toBe(U);
		expect(mask('blu')).toBe(U);
		expect(mask('black')).toBe(B);
		expect(mask('nero')).toBe(B);
		expect(mask('white')).toBe(W);
		expect(mask('bianco')).toBe(W);
		expect(mask('green')).toBe(G);
		expect(mask('verde')).toBe(G);
		expect(mask('RED')).toBe(R);
	});

	it('legge incolore e multicolore', () => {
		for (const raw of ['c', 'C', 'colorless', 'incolore']) {
			expect(parseColorValue(raw)).toEqual({ kind: 'colorless' });
		}
		for (const raw of ['m', 'M', 'multicolor', 'multicolore']) {
			expect(parseColorValue(raw)).toEqual({ kind: 'multicolor' });
		}
	});

	it('legge le 10 gilde', () => {
		const guilds: Record<string, number> = {
			azorius: W | U,
			dimir: U | B,
			rakdos: B | R,
			gruul: R | G,
			selesnya: G | W,
			orzhov: W | B,
			izzet: U | R,
			golgari: B | G,
			boros: R | W,
			simic: G | U
		};
		for (const [name, m] of Object.entries(guilds)) {
			expect(mask(name), name).toBe(m);
			expect(mask(name.toUpperCase()), name).toBe(m);
		}
	});

	it('legge le 10 frazioni', () => {
		const shards: Record<string, number> = {
			bant: G | W | U,
			esper: W | U | B,
			grixis: U | B | R,
			jund: B | R | G,
			naya: R | G | W,
			abzan: W | B | G,
			jeskai: U | R | W,
			sultai: B | G | U,
			mardu: R | W | B,
			temur: G | U | R
		};
		for (const [name, m] of Object.entries(shards)) {
			expect(mask(name), name).toBe(m);
		}
	});

	it('restituisce null per valori non validi', () => {
		expect(parseColorValue('xyz')).toBeNull();
		expect(parseColorValue('')).toBeNull();
		expect(parseColorValue('rgx')).toBeNull();
		expect(parseColorValue('cr')).toBeNull();
		expect(parseColorValue('mr')).toBeNull();
		expect(parseColorValue('rosa')).toBeNull();
	});
});

describe('matchColor con maschere', () => {
	const m = (card: string, op: Op, value: string, colon: '>=' | '<=' = '>=') => {
		const cardMask = card === '' ? 0 : mask(card);
		return matchColor(cardMask, op, parseColorValue(value)!, colon);
	};

	it('c:rg vale >= per default', () => {
		expect(m('rgw', ':', 'rg')).toBe(true);
		expect(m('r', ':', 'rg')).toBe(false);
	});

	it('c=rg richiede maschera identica', () => {
		expect(m('rgw', '=', 'rg')).toBe(false);
		expect(m('rg', '=', 'rg')).toBe(true);
	});

	it('c<=rg richiede un sottoinsieme', () => {
		expect(m('r', '<=', 'rg')).toBe(true);
		expect(m('', '<=', 'rg')).toBe(true);
		expect(m('rw', '<=', 'rg')).toBe(false);
	});

	it('id: vale <= (defaultColon)', () => {
		expect(m('r', ':', 'rg', '<=')).toBe(true);
		expect(m('rw', ':', 'rg', '<=')).toBe(false);
	});

	it('!=, > e < su maschere', () => {
		expect(m('r', '!=', 'r')).toBe(false);
		expect(m('rg', '!=', 'r')).toBe(true);
		expect(m('rg', '>', 'r')).toBe(true);
		expect(m('r', '>', 'r')).toBe(false);
		expect(m('rw', '>', 'rg')).toBe(false);
		expect(m('', '<', 'r')).toBe(true);
		expect(m('r', '<', 'r')).toBe(false);
		expect(m('rw', '<', 'rg')).toBe(false);
	});

	it('>= confronta con la maschera', () => {
		expect(m('rgw', '>=', 'rg')).toBe(true);
		expect(m('r', '>=', 'rg')).toBe(false);
	});
});

describe('matchColor con incolore', () => {
	const colorless = { kind: 'colorless' } as const;

	it('c:c vale solo per maschera 0', () => {
		expect(matchColor(0, ':', colorless, '>=')).toBe(true);
		expect(matchColor(R, ':', colorless, '>=')).toBe(false);
		expect(matchColor(0, '=', colorless, '>=')).toBe(true);
		expect(matchColor(0, '<=', colorless, '>=')).toBe(true);
		expect(matchColor(R, '<=', colorless, '>=')).toBe(false);
	});

	it('!= e > richiedono almeno un colore', () => {
		expect(matchColor(R, '!=', colorless, '>=')).toBe(true);
		expect(matchColor(0, '!=', colorless, '>=')).toBe(false);
		expect(matchColor(R, '>', colorless, '>=')).toBe(true);
		expect(matchColor(0, '>', colorless, '>=')).toBe(false);
	});

	it('>= è sempre vero e < sempre falso', () => {
		expect(matchColor(0, '>=', colorless, '>=')).toBe(true);
		expect(matchColor(R | G, '>=', colorless, '>=')).toBe(true);
		expect(matchColor(0, '<', colorless, '>=')).toBe(false);
		expect(matchColor(R, '<', colorless, '>=')).toBe(false);
	});

	it('id:c usa lo stesso comportamento di c:c', () => {
		expect(matchColor(0, ':', colorless, '<=')).toBe(true);
		expect(matchColor(R, ':', colorless, '<=')).toBe(false);
	});
});

describe('matchColor con multicolore', () => {
	const multi = { kind: 'multicolor' } as const;

	it('c:m richiede almeno due bit', () => {
		expect(matchColor(R, ':', multi, '>=')).toBe(false);
		expect(matchColor(R | G, ':', multi, '>=')).toBe(true);
		expect(matchColor(0, ':', multi, '>=')).toBe(false);
		expect(matchColor(R | G | W, ':', multi, '>=')).toBe(true);
		expect(matchColor(R | G, ':', multi, '<=')).toBe(true);
	});

	it('=, >= vogliono almeno due bit', () => {
		expect(matchColor(R | G, '=', multi, '>=')).toBe(true);
		expect(matchColor(R, '=', multi, '>=')).toBe(false);
		expect(matchColor(R | G, '>=', multi, '>=')).toBe(true);
		expect(matchColor(R, '>=', multi, '>=')).toBe(false);
	});

	it('!= e < vogliono meno di due bit', () => {
		expect(matchColor(R, '!=', multi, '>=')).toBe(true);
		expect(matchColor(R | G, '!=', multi, '>=')).toBe(false);
		expect(matchColor(0, '<', multi, '>=')).toBe(true);
		expect(matchColor(R | G, '<', multi, '>=')).toBe(false);
	});

	it('<= e > vogliono almeno due bit', () => {
		expect(matchColor(R | G, '<=', multi, '>=')).toBe(true);
		expect(matchColor(R, '<=', multi, '>=')).toBe(false);
		expect(matchColor(R | G, '>', multi, '>=')).toBe(true);
		expect(matchColor(R, '>', multi, '>=')).toBe(false);
	});
});
