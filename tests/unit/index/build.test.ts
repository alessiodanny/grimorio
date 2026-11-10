import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { gramsOf, mayContain } from '#lib/query/grams';
import { normalize } from '#lib/query/normalize';
import { buildIndex, printingKey, type PrintingInput } from '#lib/server/index/build';
import type { OracleCardRow, PrintingRow } from '#lib/server/db/schema';
import { mapOracle, mapPrinting } from '#lib/server/scryfall/map';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const read = (f: string) => JSON.parse(readFileSync(`tests/fixtures/mini/${f}`, 'utf8')) as Json[];
const oracleJson = read('oracle_cards.json');
const printJson = read('all_cards.json');

const oracleOf = (name: string, over: Partial<OracleCardRow> = {}): OracleCardRow => ({
	...(mapOracle(oracleJson.find((c) => c.name === name)!) as OracleCardRow),
	...over
});
const printingsOf = (name: string): PrintingRow[] => {
	const id = oracleJson.find((c) => c.name === name)!.oracle_id;
	return printJson.filter((c) => c.oracle_id === id).map((c) => mapPrinting(c) as PrintingRow);
};

let counter = 0;
const printing = (oracleId: string, over: Partial<PrintingRow> = {}): PrintingRow => ({
	...(mapPrinting(printJson[0]) as PrintingRow),
	id: `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`,
	oracleId,
	setCode: 'tst',
	collectorNumber: String(counter),
	lang: 'en',
	rarity: 'common',
	releasedAt: '2020-01-01',
	artist: null,
	printedName: null,
	printedTypeLine: null,
	printedText: null,
	promo: false,
	digital: false,
	highresImage: true,
	...over
});

const oracle0 = () => oracleOf('Serra Angel');
const noPrices = new Map<string, { eur: number | null; usd: number | null }>();
const build = (name: string, over: Partial<OracleCardRow> = {}) => {
	const oracle = oracleOf(name, over);
	const index = buildIndex([oracle], printingsOf(name), noPrices);
	return index.cards[0];
};

describe('buildIndex', () => {
	it('indexes every card by oracle id', () => {
		const oracles = oracleJson.map((c) => mapOracle(c) as OracleCardRow);
		const prints = printJson.map((c) => mapPrinting(c) as PrintingRow);
		const index = buildIndex(oracles, prints, noPrices);
		expect(index.cards).toHaveLength(50);
		expect(index.byOracleId.get(oracles[0].oracleId)).toBe(index.cards[0]);
		expect(index.builtAt).toBeInstanceOf(Date);
		expect(index.cards.reduce((n, c) => n + c.printings.length, 0)).toBe(393);
	});

	it('finds the card of every printing by set, collector number and language', () => {
		const oracles = oracleJson.map((c) => mapOracle(c) as OracleCardRow);
		const prints = printJson.map((c) => mapPrinting(c) as PrintingRow);
		const index = buildIndex(oracles, prints, noPrices);
		expect(index.byPrinting.size).toBe(393);
		for (const card of index.cards) {
			for (const p of card.printings)
				expect(index.byPrinting.get(printingKey(p.set, p.cn, p.lang))).toBe(card);
		}
		const ja = prints.find((p) => p.lang === 'ja')!;
		const card = index.byPrinting.get(
			printingKey(ja.setCode.toLowerCase(), ja.collectorNumber, 'ja')
		);
		expect(card?.oracleId).toBe(ja.oracleId);
		expect(
			index.byPrinting.get(printingKey(ja.setCode.toLowerCase(), ja.collectorNumber, 'xx'))
		).toBeUndefined();
	});

	it('Fire // Ice has two faces and both texts in textNorm', () => {
		const card = build('Fire // Ice');
		expect(card.faces).toHaveLength(2);
		expect(card.faces.map((f) => f.name)).toEqual(['Fire', 'Ice']);
		expect(card.faces[0].manaCost).toBe('{1}{R}');
		expect(card.textNorm).toContain('fire deals 2 damage divided as you choose');
		expect(card.textNorm).toContain('tap target permanent');
		expect(card.textNorm).toBe(card.faces.map((f) => f.textNorm).join('\n'));
		expect(card.typeNorm).toBe(card.faces.map((f) => f.typeNorm).join('\n'));
		expect(card.colorMask).toBe(2 | 8);
		expect(card.manaSymbols).toEqual({ '1': 2, R: 1, U: 1 });
	});

	it('a single-face card gets one face from the top-level fields', () => {
		const card = build('Lightning Bolt');
		expect(card.faces).toEqual([
			{
				name: 'Lightning Bolt',
				nameNorm: 'lightning bolt',
				manaCost: '{R}',
				typeLine: 'Instant',
				typeNorm: 'instant',
				text: 'Lightning Bolt deals 3 damage to any target.',
				textNorm: 'lightning bolt deals 3 damage to any target.',
				colorMask: 8,
				manaSymbols: { R: 1 },
				power: null,
				toughness: null,
				loyalty: null
			}
		]);
		expect(card).toMatchObject({
			nameNorm: 'lightning bolt',
			cmc: 1,
			colorMask: 8,
			identityMask: 8,
			power: null,
			powerRaw: null,
			isExtra: false
		});
	});

	it('leaves reminder text out of the searchable text, like Scryfall o: (it stays in text)', () => {
		const cleave = build('Lightning Bolt', { oracleText: 'Search for a [basic land] card.' });
		expect(cleave.textNorm).toBe('search for a basic land card.');
		const text = 'Flying\nCycling {2} ({2}, Discard this card: Draw a card.)\n(Only reminder.)';
		const card = build('Lightning Bolt', { oracleText: text });
		expect(card.faces[0].text).toBe(text);
		expect(card.faces[0].textNorm).toBe('flying\ncycling {2}');
		expect(card.textNorm).toBe('flying\ncycling {2}');
		const [it] = buildIndex(
			[oracleOf('Lightning Bolt')],
			[
				printing(oracleOf('Lightning Bolt').oracleId, {
					lang: 'it',
					printedName: 'Fulmine',
					printedText: 'Volare (Questa creatura può bloccare.)'
				})
			],
			noPrices
		).cards[0].localized;
		expect(it.textNorm).toBe('volare');
		expect(it.text).toBe('Volare (Questa creatura può bloccare.)');
	});

	it('summarizes the sets and languages of the printings for s: and lang:', () => {
		const card = build('Lightning Bolt');
		const sets = new Set(card.printings.map((p) => p.set));
		const langs = new Set(card.printings.map((p) => p.lang));
		expect(card.printingSets).toBe(` ${[...sets].join(' ')} `);
		expect(card.printingLangs).toBe(` ${[...langs].join(' ')} `);
	});

	it('builds a trigram bitset over the localized names, types and texts', () => {
		const card = build('Lightning Bolt');
		expect(card.localizedGrams).toBeInstanceOf(Uint32Array);
		for (const lit of ['fulmine', 'infligge 3', '稲妻'])
			expect(mayContain(card.localizedGrams, gramsOf(lit)), lit).toBe(true);
		for (const l of card.localized)
			for (const text of [l.nameNorm, l.typeNorm, l.textNorm])
				expect(mayContain(card.localizedGrams, gramsOf(text)), text).toBe(true);
		expect(mayContain(card.localizedGrams, gramsOf('enters the battlefield'))).toBe(false);
		expect(build('Lightning Bolt').localized.length).toBeGreaterThan(0);
		const noLocalized = buildIndex([oracleOf('Black Lotus')], [], noPrices).cards[0];
		expect(noLocalized.localizedGrams).toBeUndefined();
	});

	it('keeps one localized entry per language, from the newest printing with a printed name', () => {
		const card = build('Lightning Bolt');
		const langs = card.localized.map((l) => l.lang);
		expect(langs).toEqual([...new Set(langs)]);
		expect(langs).not.toContain('en');
		const it = card.localized.find((l) => l.lang === 'it')!;
		expect(it.name).toBe('Fulmine');
		expect(it.nameNorm).toBe('fulmine');
		expect(it.typeNorm).toBe(normalize(it.typeLine ?? ''));
		expect(it.textNorm).toBe(normalize(it.text ?? ''));
		expect(card.localized.find((l) => l.lang === 'ja')!.name).toBe('稲妻');
	});

	it('takes the localized entry from the newest printing of that language', () => {
		const oracle = oracleOf('Lightning Bolt');
		const prints = [
			printing(oracle.oracleId, { lang: 'it', printedName: 'Vecchio', releasedAt: '2010-01-01' }),
			printing(oracle.oracleId, { lang: 'it', printedName: 'Nuovo', releasedAt: '2022-01-01' }),
			printing(oracle.oracleId, { lang: 'it', printedName: null, releasedAt: '2025-01-01' }),
			printing(oracle.oracleId, { lang: 'en', printedName: 'Ignorato', releasedAt: '2025-01-01' })
		];
		const [card] = buildIndex([oracle], prints, noPrices).cards;
		expect(card.localized).toHaveLength(1);
		expect(card.localized[0]).toMatchObject({ lang: 'it', name: 'Nuovo' });
	});

	it('normalizes names like the query side does', () => {
		const oracle = oracleOf('Lightning Bolt', { name: 'ÀRIA' });
		const prints = [printing(oracle.oracleId, { lang: 'it', printedName: 'l’Ira' })];
		const [card] = buildIndex([oracle], prints, noPrices).cards;
		expect(card.nameNorm).toBe(normalize('ÀRIA'));
		expect(card.nameNorm).toBe('aria');
		expect(card.localized[0].nameNorm).toBe(normalize('l’Ira'));
		expect(card.localized[0].nameNorm).toBe("l'ira");
	});

	it('lowercases set and lang, derives rank, year, artist and images', () => {
		const oracle = oracleOf('Lightning Bolt');
		const prints = [
			printing(oracle.oracleId, {
				setCode: 'M10',
				lang: 'ZHS',
				rarity: 'mythic',
				releasedAt: '2009-07-17',
				artist: 'Christopher Rush',
				imageUris: [
					{ small: 's', normal: 'https://x/front.jpg', large: 'l', art_crop: 'a' },
					{ small: 's', normal: 'https://x/back.jpg', large: 'l', art_crop: 'a' }
				]
			}),
			printing(oracle.oracleId, { rarity: 'bonus', imageUris: null, artist: 'Zoë' }),
			printing(oracle.oracleId, { rarity: 'weird' })
		];
		const [card] = buildIndex([oracle], prints, noPrices).cards;
		const first = card.printings.find((p) => p.set === 'm10')!;
		expect(first).toMatchObject({
			set: 'm10',
			lang: 'zhs',
			rarityRank: 3,
			year: 2009,
			released: '2009-07-17',
			artistNorm: 'christopher rush',
			image: { normal: 'https://x/front.jpg', back: 'https://x/back.jpg' },
			promo: false,
			digital: false,
			highres: true
		});
		const bonus = card.printings.find((p) => p.rarityRank === 5)!;
		expect(bonus.image).toBeNull();
		expect(bonus.artistNorm).toBe('zoe');
		expect(card.printings.find((p) => p.cn === prints[2].collectorNumber)!.rarityRank).toBe(4);
		// single-face image has no back
		const [single] = buildIndex(
			[oracle],
			[
				printing(oracle.oracleId, {
					imageUris: [{ small: 's', normal: 'n', large: 'l', art_crop: 'a' }]
				})
			],
			noPrices
		).cards;
		expect(single.printings[0].image).toEqual({ normal: 'n' });
	});

	it('sorts printings newest first and attaches the latest prices', () => {
		const oracle = oracleOf('Lightning Bolt');
		const a = printing(oracle.oracleId, { releasedAt: '2001-01-01' });
		const b = printing(oracle.oracleId, { releasedAt: '2024-01-01' });
		const c = printing(oracle.oracleId, { releasedAt: '2012-01-01' });
		const prices = new Map([
			[b.id, { eur: 1.5, usd: null }],
			[c.id, { eur: null, usd: 2 }]
		]);
		const [card] = buildIndex([oracle], [a, b, c], prices).cards;
		expect(card.printings.map((p) => p.id)).toEqual([b.id, c.id, a.id]);
		expect(card.printings.map((p) => [p.eur, p.usd])).toEqual([
			[1.5, null],
			[null, 2],
			[null, null]
		]);
	});

	it('attaches the Cardmarket and CardTrader minimums, null when missing', () => {
		const oracle = oracleOf('Lightning Bolt');
		const en = printing(oracle.oracleId, { lang: 'en' });
		const it = printing(oracle.oracleId, { lang: 'it' });
		const prices = new Map([
			[en.id, { eur: 1, usd: null, cm: 0.5, ct: 0.8 }],
			[it.id, { eur: null, usd: null, cm: 0.5, ct: 1.2 }]
		]);
		const [card] = buildIndex([oracle], [en, it], prices).cards;
		const byLang = Object.fromEntries(card.printings.map((p) => [p.lang, [p.cm, p.ct]]));
		expect(byLang).toEqual({ en: [0.5, 0.8], it: [0.5, 1.2] });

		const [bare] = buildIndex([oracle], [en], noPrices).cards;
		expect([bare.printings[0].cm, bare.printings[0].ct]).toEqual([null, null]);
	});

	describe('preferred', () => {
		const oracle = oracleOf('Lightning Bolt');
		const pick = (prints: PrintingRow[]) => {
			const [card] = buildIndex([oracle], prints, noPrices).cards;
			return card.printings[card.preferred];
		};

		it('is the newest English, non-promo, non-digital, highres printing', () => {
			const good = printing(oracle.oracleId, { releasedAt: '2015-01-01' });
			const prints = [
				printing(oracle.oracleId, { releasedAt: '2010-01-01' }),
				good,
				printing(oracle.oracleId, { releasedAt: '2026-01-01', promo: true }),
				printing(oracle.oracleId, { releasedAt: '2026-01-01', digital: true }),
				printing(oracle.oracleId, { releasedAt: '2026-01-01', highresImage: false }),
				printing(oracle.oracleId, { releasedAt: '2026-01-01', lang: 'it', printedName: 'Fulmine' })
			];
			expect(pick(prints).id).toBe(good.id);
		});

		it('falls back to the newest printing overall', () => {
			const newest = printing(oracle.oracleId, { releasedAt: '2026-01-01', promo: true });
			const prints = [
				printing(oracle.oracleId, { releasedAt: '2010-01-01', digital: true }),
				newest,
				printing(oracle.oracleId, { releasedAt: '2020-01-01', lang: 'ja', printedName: '稲妻' })
			];
			expect(pick(prints).id).toBe(newest.id);
		});
	});

	describe('cards Scryfall hides unless include:extras', () => {
		const oracle = oracleOf('Lightning Bolt');
		const hidden = (over: Partial<OracleCardRow>, prints: PrintingInput[]) =>
			buildIndex([{ ...oracle, ...over }], prints, noPrices).cards[0].isExtra;

		it('content warning cards', () => {
			expect(hidden({ contentWarning: true }, [printing(oracle.oracleId)])).toBe(true);
		});
		it('cards with only playtest printings', () => {
			const playtest = () => printing(oracle.oracleId, { promoTypes: ['playtest'] });
			expect(hidden({}, [playtest(), playtest()])).toBe(true);
			expect(hidden({}, [playtest(), printing(oracle.oracleId)])).toBe(false);
		});
		it('unplayable promotional cards: no legal format, never in boosters, digital or giveaway', () => {
			const notLegal = { legalities: { vintage: 'not_legal', commander: 'not_legal' } } as const;
			const heroes = () => ({
				...printing(oracle.oracleId, { setCode: 'ph19' }),
				setType: 'funny',
				booster: false
			});
			const specialized = () => ({
				...printing(oracle.oracleId, { digital: true }),
				booster: false
			});
			expect(hidden(notLegal, [heroes(), heroes()])).toBe(true);
			expect(hidden(notLegal, [specialized()])).toBe(true);
			// Un-cards come in boosters, legal cards are always shown
			expect(hidden(notLegal, [{ ...heroes(), booster: true }])).toBe(false);
			expect(hidden({}, [heroes()])).toBe(false);
			expect(hidden(notLegal, [{ ...printing(oracle.oracleId), booster: false }])).toBe(false);
			// funny boxed products (Unsanctioned, The List Unfinity) are shown, as on Scryfall
			const unsanctioned = { ...heroes(), setCode: 'und' };
			expect(hidden(notLegal, [unsanctioned])).toBe(false);
			expect(
				hidden(notLegal, [
					{ ...heroes(), setCode: 'hho' },
					{ ...heroes(), setCode: 'h17' }
				])
			).toBe(true);
		});
		it('cards printed only in memorabilia or token sets', () => {
			const inSet = (setType: string) => ({ ...printing(oracle.oracleId), setType });
			expect(hidden({}, [inSet('memorabilia'), inSet('token')])).toBe(true);
			expect(hidden({}, [inSet('memorabilia'), inSet('starter')])).toBe(false);
			expect(hidden({}, [printing(oracle.oracleId)])).toBe(false);
		});
	});

	it('finds artists with a quoted nickname by their plain name too', () => {
		const [p] = buildIndex(
			[oracle0()],
			[printing(oracle0().oracleId, { artist: "Rebecca “Don't Mess with Me” Guay" })],
			noPrices
		).cards[0].printings;
		expect(p.artistNorm).toContain("don't mess with me");
		expect(p.artistNorm).toContain('rebecca guay');
	});

	it('collects the flavor names of the printings, normalized', () => {
		const card = buildIndex(
			[oracle0()],
			[
				printing(oracle0().oracleId, { flavorName: 'Zinogre, Lord of Lightning' }),
				printing(oracle0().oracleId, { flavorName: 'Zinogre, Lord of Lightning' }),
				printing(oracle0().oracleId)
			],
			noPrices
		).cards[0];
		expect(card.flavorNamesNorm).toEqual(['zinogre, lord of lightning']);
	});

	it('marks extra layouts', () => {
		const extras = [
			'token',
			'double_faced_token',
			'emblem',
			'art_series',
			'vanguard',
			'planar',
			'scheme'
		];
		for (const layout of extras)
			expect(build('Lightning Bolt', { layout }).isExtra, layout).toBe(true);
		for (const layout of ['normal', 'split', 'transform', 'adventure', 'saga'])
			expect(build('Lightning Bolt', { layout }).isExtra, layout).toBe(false);
	});

	it('counts mana symbols', () => {
		expect(build('Lightning Bolt', { manaCost: '{2}{R}{R}' }).manaSymbols).toEqual({
			'2': 1,
			R: 2
		});
		expect(build('Lightning Bolt', { manaCost: '{X}{G/U}{g/u}{2/W}' }).manaSymbols).toEqual({
			X: 1,
			'G/U': 2,
			'2/W': 1
		});
		expect(build('Black Lotus', { manaCost: null }).manaSymbols).toEqual({});
	});

	it('takes mana symbols and cost from the faces when the card has no top-level cost', () => {
		const card = build('Fire // Ice', { manaCost: null });
		expect(card.manaSymbols).toEqual({ '1': 2, R: 1, U: 1 });
		expect(card.manaCost).toBe('{1}{R} // {1}{U}');
	});

	it('derives power, toughness and loyalty, with * values', () => {
		const make = (over: Partial<OracleCardRow>) => build('Lightning Bolt', over);
		expect(make({ power: '3', toughness: '4' })).toMatchObject({
			power: 3,
			toughness: 4,
			powerRaw: '3',
			toughnessRaw: '4'
		});
		expect(make({ power: '*', toughness: '1+*' })).toMatchObject({
			power: 0,
			toughness: 1,
			powerRaw: '*',
			toughnessRaw: '1+*'
		});
		// Scryfall: Infinity Elemental (∞/5) matches pow>=10
		expect(make({ power: '∞' })).toMatchObject({ power: Infinity, powerRaw: '∞' });
		expect(make({ power: '?' })).toMatchObject({ power: null, powerRaw: '?' });
		expect(make({ loyalty: '4' }).loyalty).toBe(4);
		// Scryfall counts X like *: Nissa, Steward of Elements is loy<=3
		expect(make({ loyalty: 'X' }).loyalty).toBe(0);
		expect(make({ loyalty: '*' }).loyalty).toBe(0);
		expect(make({}).loyalty).toBeNull();
	});

	it('reads power and toughness from the front face when the card has none', () => {
		const card = build('Delver of Secrets // Insectile Aberration', {
			power: null,
			toughness: null
		});
		expect(card.power).toBe(1);
		expect(card.toughness).toBe(1);
		expect(card.powerRaw).toBe('1');
	});

	it('carries keywords, legalities and the plain card fields', () => {
		const card = build('Serra Angel');
		expect(card.keywordsNorm).toEqual(['flying', 'vigilance']);
		expect(card.legalities.commander).toBe('legal');
		expect(build('Black Lotus').reserved).toBe(true);
		expect(card.oracleId).toBe(oracleOf('Serra Angel').oracleId);
		expect(card.layout).toBe('normal');
	});

	it('gives every face its own colors, mana symbols and stats (Scryfall matches any face)', () => {
		const valki = build('Valki, God of Lies // Tibalt, Cosmic Impostor');
		expect(valki.faces.map((f) => f.colorMask)).toEqual([4, 4 | 8]);
		expect(valki.faces.map((f) => f.manaSymbols)).toEqual([
			{ '1': 1, B: 1 },
			{ '5': 1, B: 1, R: 1 }
		]);
		expect(valki.faces.map((f) => [f.power, f.toughness, f.loyalty])).toEqual([
			[2, 1, null],
			[null, null, 5]
		]);
		// split cards have no face colors: every face takes the card colors
		const fireIce = build('Fire // Ice');
		expect(fireIce.faces.map((f) => f.colorMask)).toEqual([2 | 8, 2 | 8]);
		expect(fireIce.faces.map((f) => f.manaSymbols)).toEqual([
			{ '1': 1, R: 1 },
			{ '1': 1, U: 1 }
		]);
		const giant = build('Bonecrusher Giant // Stomp');
		expect(giant.faces.map((f) => f.power)).toEqual([4, null]);
	});

	it('uses the face colors when the card has no top-level colors', () => {
		const card = build('Valki, God of Lies // Tibalt, Cosmic Impostor', { colors: [] });
		expect(card.colorMask).toBe(4 | 8);
		expect(build('Lightning Bolt', { colorIdentity: ['W', 'B'] }).identityMask).toBe(1 | 4);
	});
});

describe('produced mana', () => {
	it('comes from produced_mana of Scryfall, in WUBRG order', () => {
		expect(build('Forest').producedMana).toEqual(['G']);
		expect(build('Birds of Paradise').producedMana).toEqual(['W', 'U', 'B', 'R', 'G']);
		expect(build('Sol Ring').producedMana).toEqual(['C']);
		expect(build('Lightning Bolt').producedMana).toEqual([]);
	});

	it('prefers the column read by loadIndex and ignores unknown symbols', () => {
		const oracle = { ...oracleOf('Forest'), producedMana: ['G', 'T', 'U'] };
		expect(buildIndex([oracle], printingsOf('Forest'), noPrices).cards[0].producedMana).toEqual([
			'U',
			'G'
		]);
	});
});

describe('finishes and foil prices', () => {
	it('keeps the finishes of each printing, sharing the lists', () => {
		const bolt = build('Lightning Bolt');
		for (const p of bolt.printings) expect(p.finishes.length).toBeGreaterThan(0);
		const lists = new Set(build('Lightning Bolt').printings.map((p) => p.finishes));
		expect(lists.size).toBeLessThanOrEqual(3);
	});

	it('takes the foil prices apart from the plain ones', () => {
		const printings = printingsOf('Sol Ring');
		const [first] = printings;
		const prices = new Map([
			[first.id, { eur: null, usd: null, cm: 1, ct: 2, cmFoil: 3, ctFoil: 4 }]
		]);
		const card = buildIndex([oracleOf('Sol Ring')], printings, prices).cards[0];
		expect(card.printings.find((p) => p.id === first.id)).toMatchObject({
			cm: 1,
			ct: 2,
			cmFoil: 3,
			ctFoil: 4
		});
		expect(card.printings.find((p) => p.id !== first.id)).toMatchObject({
			cmFoil: null,
			ctFoil: null
		});
	});

	it('carries the price trends, null without them', () => {
		const printings = printingsOf('Sol Ring');
		const [first] = printings;
		const trend = {
			direction: 'up' as const,
			change: 0.3,
			days: 30,
			source: 'cardmarket' as const
		};
		const prices = new Map([[first.id, { eur: null, usd: null, cm: 1, priceTrend: trend }]]);
		const card = buildIndex([oracleOf('Sol Ring')], printings, prices).cards[0];
		expect(card.printings.find((p) => p.id === first.id)).toMatchObject({
			priceTrend: trend,
			priceTrendFoil: null
		});
		expect(card.printings.find((p) => p.id !== first.id)).toMatchObject({
			priceTrend: null,
			priceTrendFoil: null,
			trendPrice: null,
			trendPriceFoil: null
		});
	});
});
