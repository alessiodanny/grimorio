import { describe, expect, it } from 'vitest';
import { findOperator, knownKeys, registerOperator, suggestKey } from '#lib/query/operators';
import { levenshtein } from '#lib/query/levenshtein';
import { makeCard, makePrinting } from './fixtures';

registerOperator({ keys: ['zt', 'ztype'], compile: () => () => true });

describe('registro operatori', () => {
	it('findOperator non distingue maiuscole/minuscole', () => {
		const op = findOperator('ZT');
		expect(op).toBeDefined();
		expect(op?.keys).toEqual(['zt', 'ztype']);
		expect(findOperator('ZType')).toBe(op);
		expect(findOperator('nope')).toBeUndefined();
	});

	it('knownKeys elenca le chiavi registrate', () => {
		expect(knownKeys()).toEqual(expect.arrayContaining(['zt', 'ztype']));
	});

	it('registrare una chiave già presente lancia un errore', () => {
		expect(() => registerOperator({ keys: ['ZT'], compile: () => () => true })).toThrow(/zt/i);
		expect(() =>
			registerOperator({ keys: ['zfresh', 'ztype'], compile: () => () => true })
		).toThrow();
		expect(findOperator('zfresh')).toBeUndefined();
	});

	it('suggestKey sulle chiavi registrate', () => {
		expect(suggestKey('ztpye', knownKeys())).toBe('ztype');
		expect(suggestKey('qqqqqqqq', knownKeys())).toBeNull();
	});
});

describe('suggestKey', () => {
	const known = ['t', 'type', 'o'];
	it('suggerisce la chiave più vicina entro distanza 2', () => {
		expect(suggestKey('tpye', known)).toBe('type');
		expect(suggestKey('TPYE', known)).toBe('type');
	});
	it('restituisce null se nulla è abbastanza vicino', () => {
		expect(suggestKey('zzzz', known)).toBeNull();
	});
	it("a pari distanza vince la prima nell'array", () => {
		expect(suggestKey('ab', ['ac', 'ad'])).toBe('ac');
		expect(suggestKey('ab', ['ad', 'ac'])).toBe('ad');
	});
	it('una corrispondenza esatta viene comunque restituita', () => {
		expect(suggestKey('type', known)).toBe('type');
	});
});

describe('levenshtein', () => {
	it('calcola la distanza di modifica classica', () => {
		expect(levenshtein('', '')).toBe(0);
		expect(levenshtein('abc', '')).toBe(3);
		expect(levenshtein('', 'abc')).toBe(3);
		expect(levenshtein('kitten', 'sitting')).toBe(3);
		expect(levenshtein('tpye', 'type')).toBe(2);
		expect(levenshtein('same', 'same')).toBe(0);
	});
});

describe('makeCard / makePrinting', () => {
	it('produce una carta coerente con i default', () => {
		const c = makeCard({});
		expect(c.name).toBe('Test Card');
		expect(c.nameNorm).toBe('test card');
		expect(c.faces).toHaveLength(1);
		expect(c.faces[0].name).toBe('Test Card');
		expect(c.typeNorm).toBe('creature — test');
		expect(c.textNorm).toBe('');
		expect(c.printings).toHaveLength(1);
		expect(c.printings[0]).toMatchObject({ set: 'tst', cn: '1', lang: 'en', highres: true });
		expect(c.preferred).toBe(0);
		expect(c.power).toBeNull();
		expect(c.layout).toBe('normal');
	});
	it('deriva nome e facce da name e permette override', () => {
		const c = makeCard({ name: 'Lightning Bolt', cmc: 1 });
		expect(c.nameNorm).toBe('lightning bolt');
		expect(c.faces[0].nameNorm).toBe('lightning bolt');
		expect(c.cmc).toBe(1);
		expect(makeCard({ name: 'X', nameNorm: 'custom' }).nameNorm).toBe('custom');
	});
	it('assegna oracleId distinti', () => {
		expect(makeCard({}).oracleId).not.toBe(makeCard({}).oracleId);
	});
	it('makePrinting applica override', () => {
		const p = makePrinting({ set: 'abc', usd: 1.5 });
		expect(p.set).toBe('abc');
		expect(p.usd).toBe(1.5);
		expect(p.year).toBe(2020);
		expect(makePrinting({}).id).not.toBe(makePrinting({}).id);
	});
});
