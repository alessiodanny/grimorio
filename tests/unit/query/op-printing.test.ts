import { describe, expect, it } from 'vitest';
import { makeCard, makePrinting } from './fixtures';
import { compile, warning } from './op-helpers';

const COMMON = 0;
const UNCOMMON = 1;
const RARE = 2;
const MYTHIC = 3;

describe('r / rarity', () => {
	const common = makePrinting({ rarityRank: COMMON });
	const mythic = makePrinting({ rarityRank: MYTHIC });
	const card = makeCard({ printings: [common, mythic] });
	it('r>=rare: true se una stampa corrisponde; con p vale solo p', () => {
		const pred = compile('r', 'rare', '>=');
		expect(pred(card)).toBe(true);
		expect(pred(card, mythic)).toBe(true);
		expect(pred(card, common)).toBe(false);
	});
	it('nomi, iniziali e tutti gli operatori', () => {
		expect(compile('rarity', 'mythic')(card)).toBe(true);
		expect(compile('r', 'm', '=')(card)).toBe(true);
		expect(compile('r', 'u')(card)).toBe(false);
		expect(compile('r', 'c')(card, common)).toBe(true);
		expect(compile('r', 'uncommon', '<')(card, common)).toBe(true);
		expect(compile('r', 'common', '<=')(card, mythic)).toBe(false);
		expect(compile('r', 'common', '>')(card, mythic)).toBe(true);
		expect(
			compile('r', 'special')(makeCard({ printings: [makePrinting({ rarityRank: 4 })] }))
		).toBe(true);
		expect(compile('r', 'b')(makeCard({ printings: [makePrinting({ rarityRank: 5 })] }))).toBe(
			true
		);
		expect(
			compile('r', 'RARE', '!=')(makeCard({ printings: [makePrinting({ rarityRank: UNCOMMON })] }))
		).toBe(true);
	});
	it('!= senza p: true se nessuna stampa è uguale', () => {
		expect(compile('r', 'common', '!=')(card)).toBe(false);
		expect(compile('r', 'rare', '!=')(card)).toBe(true);
		expect(compile('r', 'common', '!=')(card, mythic)).toBe(true);
	});
	it('rarità sconosciuta → warning', () => {
		expect(warning('r', 'epic')).toMatch(/epic/);
		expect(
			compile('r', 'rare')(makeCard({ printings: [makePrinting({ rarityRank: RARE })] }))
		).toBe(true);
	});
});

describe('s / set / e / edition', () => {
	const mh3 = makePrinting({ set: 'mh3' });
	const lea = makePrinting({ set: 'lea' });
	const card = makeCard({ printings: [mh3, lea] });
	it('non distingue le maiuscole', () => {
		expect(compile('s', 'MH3')(card)).toBe(true);
		expect(compile('set', 'mh3')(card)).toBe(true);
		expect(compile('e', 'Lea')(card)).toBe(true);
		expect(compile('edition', 'xyz')(card)).toBe(false);
	});
	it('con p valuta solo quella stampa', () => {
		expect(compile('s', 'mh3')(card, lea)).toBe(false);
		expect(compile('s', 'mh3')(card, mh3)).toBe(true);
	});
	it('= e !=', () => {
		expect(compile('s', 'mh3', '=')(card)).toBe(true);
		expect(compile('s', 'mh3', '!=')(card)).toBe(false);
		expect(compile('s', 'xyz', '!=')(card)).toBe(true);
		expect(compile('s', 'mh3', '!=')(card, lea)).toBe(true);
	});
	it('altri operatori → warning', () => {
		expect(warning('s', 'mh3', '>')).toMatch(/s/);
	});
});

describe('year', () => {
	const card = makeCard({
		printings: [makePrinting({ year: 1993 }), makePrinting({ year: 2024 })]
	});
	it('confronta p.year; senza p basta una stampa', () => {
		expect(compile('year', '1993')(card)).toBe(true);
		expect(compile('year', '2000')(card)).toBe(false);
		expect(compile('year', '2020', '>=')(card)).toBe(true);
		expect(compile('year', '1990', '<')(card)).toBe(false);
		expect(compile('year', '1995', '<')(card)).toBe(true);
		expect(compile('year', '1993', '<=')(card)).toBe(true);
		expect(compile('year', '2024', '>')(card)).toBe(false);
		expect(compile('year', '2020', '>=')(card, card.printings[0])).toBe(false);
		expect(compile('year', '1993', '=')(card, card.printings[0])).toBe(true);
		expect(compile('year', '1993', '!=')(card, card.printings[0])).toBe(false);
		expect(compile('year', '1993', '!=')(card)).toBe(false);
		expect(compile('year', '2000', '!=')(card)).toBe(true);
		expect(warning('year', 'old')).toMatch(/old/);
	});
});

describe('lang', () => {
	const en = makePrinting({ lang: 'en' });
	const it_ = makePrinting({ lang: 'it' });
	const card = makeCard({ printings: [en, it_] });
	it('lang:any è sempre true', () => {
		expect(compile('lang', 'any')(card)).toBe(true);
		expect(compile('lang', 'ANY')(makeCard({ printings: [] }))).toBe(true);
	});
	it('lang:it: almeno una stampa it', () => {
		expect(compile('lang', 'it')(card)).toBe(true);
		expect(compile('lang', 'IT')(card)).toBe(true);
		expect(compile('lang', 'ja')(card)).toBe(false);
		expect(compile('lang', 'it')(card, en)).toBe(false);
		expect(compile('lang', 'it')(card, it_)).toBe(true);
		expect(compile('lang', 'it', '!=')(card)).toBe(false);
		expect(compile('lang', 'ja', '!=')(card)).toBe(true);
		expect(compile('lang', 'it', '=')(card)).toBe(true);
		expect(warning('lang', 'it', '>')).toMatch(/lang/);
	});
});

describe('eur / usd', () => {
	const cheap = makePrinting({ eur: 0.5, usd: 0.6 });
	const dear = makePrinting({ eur: 20, usd: 25 });
	const none = makePrinting({ eur: null, usd: null });
	const card = makeCard({ printings: [dear, none, cheap] });
	it('senza p basta una stampa con un prezzo che soddisfa il confronto (Scryfall)', () => {
		expect(compile('eur', '1', '<')(card)).toBe(true);
		expect(compile('eur', '0.5')(card)).toBe(true);
		expect(compile('eur', '0.5', '>')(card)).toBe(true);
		expect(compile('usd', '100', '>')(card)).toBe(false);
		expect(compile('usd', '20', '>=')(card)).toBe(true);
		expect(compile('usd', '0.6', '!=')(card)).toBe(true);
		expect(compile('usd', '0.6', '!=')(makeCard({ printings: [cheap, none] }))).toBe(false);
	});
	it('con p usa il prezzo di quella stampa', () => {
		expect(compile('eur', '1', '<')(card, cheap)).toBe(true);
		expect(compile('eur', '1', '<')(card, dear)).toBe(false);
		expect(compile('usd', '10', '>')(card, dear)).toBe(true);
		expect(compile('eur', '1', '<')(card, none)).toBe(false);
		expect(compile('eur', '1', '!=')(card, none)).toBe(false);
	});
	it('carta senza prezzi → false', () => {
		const noPrices = makeCard({ printings: [makePrinting(), makePrinting()] });
		expect(compile('eur', '1', '<')(noPrices)).toBe(false);
		expect(compile('usd', '1', '>')(noPrices)).toBe(false);
		expect(compile('usd', '1', '!=')(noPrices)).toBe(false);
		expect(compile('eur', '0')(makeCard({ printings: [] }))).toBe(false);
	});
	it('valore non numerico → warning', () => {
		expect(warning('eur', 'cheap')).toMatch(/cheap/);
	});
});

describe('s: e lang: senza stampa usano il riassunto della carta', () => {
	const prints = [
		makePrinting({ set: 'lea', lang: 'en' }),
		makePrinting({ set: 'm19', lang: 'ja' })
	];
	const plain = makeCard({ printings: prints });
	const summarized = makeCard({
		printings: prints,
		printingSets: ' lea m19 ',
		printingLangs: ' en ja '
	});
	it('stessi risultati con e senza riassunto', () => {
		for (const [key, raw, op, expected] of [
			['s', 'm19', ':', true],
			['s', 'm1', ':', false],
			['s', 'lea', '!=', false],
			['s', 'dom', '!=', true],
			['lang', 'ja', ':', true],
			['lang', 'j', ':', false],
			['lang', 'it', '!=', true],
			['s', 'lea m19', ':', false]
		] as const) {
			expect(compile(key, raw, op)(plain), `${key}${op}${raw}`).toBe(expected);
			expect(compile(key, raw, op)(summarized), `${key}${op}${raw}`).toBe(expected);
		}
	});
});

describe('cm / ct', () => {
	const it_ = makePrinting({ lang: 'it', cm: 0.4, ct: 0.9 });
	const en = makePrinting({ lang: 'en', cm: 0.4, ct: 1.5 });
	const none = makePrinting({ lang: 'ja' });
	const card = makeCard({ printings: [en, it_, none] });
	it('come eur: basta una stampa, con p quella stampa', () => {
		expect(compile('ct', '1', '<')(card)).toBe(true);
		expect(compile('ct', '1', '<')(card, en)).toBe(false);
		expect(compile('ct', '1', '<')(card, it_)).toBe(true);
		expect(compile('cm', '0.4')(card)).toBe(true);
		expect(compile('cm', '0.3', '<=')(card)).toBe(false);
		expect(compile('ct', '1', '!=')(card, none)).toBe(false);
	});
	it('valore non numerico → avviso', () => {
		expect(warning('ct', 'abc')).toMatch(/ct/);
		expect(warning('cm', 'x')).toMatch(/cm/);
	});
});
