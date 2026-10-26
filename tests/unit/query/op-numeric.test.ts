import { describe, expect, it } from 'vitest';
import { B, G, R, U, W } from '#lib/query/colors';
import { makeCard, makeFace } from './fixtures';
import { compile, warning } from './op-helpers';

describe('mv / cmc / manavalue', () => {
	const card = makeCard({ cmc: 3 });
	it('confronta con tutti gli operatori', () => {
		expect(compile('mv', '3')(card)).toBe(true);
		expect(compile('mv', '3', '=')(card)).toBe(true);
		expect(compile('mv', '4')(card)).toBe(false);
		expect(compile('cmc', '3', '!=')(card)).toBe(false);
		expect(compile('manavalue', '2', '!=')(card)).toBe(true);
		expect(compile('mv', '3', '>')(card)).toBe(false);
		expect(compile('mv', '3', '>=')(card)).toBe(true);
		expect(compile('mv', '3', '<')(card)).toBe(false);
		expect(compile('mv', '3', '<=')(card)).toBe(true);
		expect(compile('mv', '2.5', '>')(card)).toBe(true);
	});
	it('mv:even e mv:odd', () => {
		expect(compile('mv', 'even')(makeCard({ cmc: 4 }))).toBe(true);
		expect(compile('mv', 'even')(makeCard({ cmc: 0 }))).toBe(true);
		expect(compile('mv', 'even')(makeCard({ cmc: 3 }))).toBe(false);
		expect(compile('mv', 'odd', '=')(makeCard({ cmc: 3 }))).toBe(true);
		expect(compile('mv', 'odd')(makeCard({ cmc: 4 }))).toBe(false);
		expect(compile('mv', 'even')(makeCard({ cmc: 2.5 }))).toBe(false);
		expect(compile('mv', 'odd')(makeCard({ cmc: 2.5 }))).toBe(false);
		expect(warning('mv', 'even', '>')).toMatch(/mv/);
		expect(warning('mv', 'odd', '!=')).toMatch(/mv/);
	});
	it('valore non numerico → warning', () => {
		expect(warning('mv', 'abc')).toMatch(/abc/);
		expect(warning('mv', 'Infinity')).toMatch(/Infinity/);
		expect(warning('mv', '')).toMatch(/mv/);
	});
});

describe('pow / tou / loy', () => {
	const card = makeCard({ power: 3, toughness: 2, loyalty: 4 });
	it('confronta forza, costituzione e lealtà', () => {
		expect(compile('pow', '3')(card)).toBe(true);
		expect(compile('power', '3', '>=')(card)).toBe(true);
		expect(compile('power', '4', '>=')(card)).toBe(false);
		expect(compile('tou', '2', '=')(card)).toBe(true);
		expect(compile('toughness', '2', '<')(card)).toBe(false);
		expect(compile('loy', '4', '<=')(card)).toBe(true);
		expect(compile('loyalty', '4', '!=')(card)).toBe(false);
		expect(warning('pow', 'x')).toMatch(/x/);
	});
	it('valore nullo → sempre false, anche con !=', () => {
		const none = makeCard();
		expect(compile('pow', '3')(none)).toBe(false);
		expect(compile('pow', '3', '!=')(none)).toBe(false);
		expect(compile('tou', '0', '<=')(none)).toBe(false);
		expect(compile('loy', '0', '>=')(none)).toBe(false);
	});
	it("pow>=3 con powerRaw '*' (vale 0) → false", () => {
		const star = makeCard({ power: 0, powerRaw: '*' });
		expect(compile('pow', '3', '>=')(star)).toBe(false);
		expect(compile('pow', '0')(star)).toBe(true);
	});
});

describe('c / id', () => {
	const rg = makeCard({ colorMask: R | G, identityMask: R | G | W });
	it('c: usa >= come default', () => {
		expect(compile('c', 'r')(rg)).toBe(true);
		expect(compile('color', 'rg', '=')(rg)).toBe(true);
		expect(compile('c', 'u')(rg)).toBe(false);
		expect(compile('c', 'rgu', '<=')(rg)).toBe(true);
		expect(compile('c', 'c')(makeCard())).toBe(true);
		expect(compile('c', 'm')(rg)).toBe(true);
	});
	it('id: usa <= come default sull identità', () => {
		expect(compile('id', 'rgw')(rg)).toBe(true);
		expect(compile('identity', 'rg')(rg)).toBe(false);
		expect(compile('id', 'rgwb')(rg)).toBe(true);
		expect(compile('id', 'w', '>=')(rg)).toBe(true);
		expect(compile('id', 'u', '>=')(rg)).toBe(false);
		expect(compile('id', 'rgw', '=')(rg)).toBe(true);
	});
	it('colore non valido → warning', () => {
		expect(warning('c', 'zzz')).toMatch(/zzz/);
		expect(warning('id', 'xyz')).toMatch(/xyz/);
	});
	it('non usa maschere sbagliate', () => {
		expect(compile('c', 'b')(makeCard({ colorMask: B, identityMask: U }))).toBe(true);
		expect(compile('id', 'b')(makeCard({ colorMask: B, identityMask: U }))).toBe(false);
	});
});

describe('m / mana', () => {
	const card = makeCard({ manaSymbols: { R: 2, '2': 1, 'G/U': 1 } });
	it('m:rr e m:{R}{R} richiedono almeno due R', () => {
		expect(compile('m', 'rr')(card)).toBe(true);
		expect(compile('m', '{R}{R}')(card)).toBe(true);
		expect(compile('mana', 'rrr')(card)).toBe(false);
		expect(compile('m', '{R}{R}{R}')(card)).toBe(false);
		expect(compile('m', 'rr', '>=')(card)).toBe(true);
	});
	it('simboli ibridi, generici e minuscole', () => {
		expect(compile('m', '{G/U}')(card)).toBe(true);
		expect(compile('m', '{g/u}')(card)).toBe(true);
		expect(compile('m', '{U/G}')(card)).toBe(false);
		expect(compile('m', '2')(card)).toBe(true);
		expect(compile('m', '{2}')(card)).toBe(true);
		expect(compile('m', '3')(card)).toBe(false);
		expect(compile('m', '2rr')(card)).toBe(true);
		expect(compile('m', '{10}')(makeCard({ manaSymbols: { '10': 1 } }))).toBe(true);
		expect(compile('m', 'w')(card)).toBe(false);
	});
	it('= richiede lo stesso multiset, != lo nega', () => {
		const exact = makeCard({ manaSymbols: { R: 2, '2': 1 } });
		expect(compile('m', '2rr', '=')(exact)).toBe(true);
		expect(compile('m', '{R}{R}{2}', '=')(exact)).toBe(true);
		expect(compile('m', 'rr', '=')(exact)).toBe(false);
		expect(compile('m', 'rr', '!=')(exact)).toBe(true);
		expect(compile('m', '2rr', '!=')(exact)).toBe(false);
		expect(compile('m', 'r', '=')(makeCard())).toBe(false);
	});
	it('operatori di ordine e simboli non validi → warning', () => {
		expect(warning('m', 'rr', '>')).toMatch(/m/);
		expect(warning('m', 'rr', '<=')).toMatch(/m/);
		expect(warning('m', 'r!')).toMatch(/r!/);
		expect(warning('m', '{R')).toMatch(/\{R/);
		expect(warning('m', '{}')).toMatch(/m/);
	});
});

describe('carte a più facce (Scryfall: basta una faccia)', () => {
	// Archangel Avacyn // Avacyn, the Purifier: W 4/4 // R 6/5
	const avacyn = makeCard({
		colorMask: W | R,
		power: 4,
		toughness: 4,
		faces: [
			makeFace({ name: 'Archangel Avacyn', colorMask: W, power: 4, toughness: 4 }),
			makeFace({ name: 'Avacyn, the Purifier', colorMask: R, power: 6, toughness: 5 })
		]
	});
	// Nissa, Vastwood Seer // Nissa, Sage Animist: creature 2/2 // planeswalker loyalty 3
	const nissa = makeCard({
		power: 2,
		faces: [
			makeFace({ power: 2, toughness: 2 }),
			makeFace({ typeLine: 'Legendary Planeswalker — Nissa', loyalty: 3 })
		]
	});
	// Bonecrusher Giant // Stomp: {2}{R} // {1}{R}
	const giant = makeCard({
		manaSymbols: { '2': 1, '1': 1, R: 2 },
		faces: [
			makeFace({ manaSymbols: { '2': 1, R: 1 } }),
			makeFace({ manaSymbols: { '1': 1, R: 1 } })
		]
	});

	it('pow, tou e loy confrontano ogni faccia', () => {
		expect(compile('pow', '5', '>=')(avacyn)).toBe(true);
		expect(compile('tou', '5')(avacyn)).toBe(true);
		expect(compile('pow', '7', '>=')(avacyn)).toBe(false);
		expect(compile('loy', '3', '<=')(nissa)).toBe(true);
	});
	it('c usa i colori di ogni faccia: Avacyn è c=w e c=r ma non c=wr né multicolore', () => {
		expect(compile('c', 'w', '=')(avacyn)).toBe(true);
		expect(compile('c', 'r', '=')(avacyn)).toBe(true);
		expect(compile('c', 'wr', '=')(avacyn)).toBe(false);
		expect(compile('c', 'm')(avacyn)).toBe(false);
		expect(compile('c', 'w', '<=')(avacyn)).toBe(true);
	});
	it('id resta sulla carta intera', () => {
		const card = makeCard({ identityMask: W | R, faces: avacyn.faces });
		expect(compile('id', 'wr', '=')(card)).toBe(true);
	});
	it('m confronta il costo di ogni faccia', () => {
		expect(compile('m', 'rr')(giant)).toBe(false);
		expect(compile('m', '{1}{R}', '=')(giant)).toBe(true);
		expect(compile('m', '{2}{R}', '=')(giant)).toBe(true);
		expect(compile('m', '{2}{R}', '!=')(giant)).toBe(false);
	});
});
