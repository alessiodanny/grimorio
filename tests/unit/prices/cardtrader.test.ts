import { describe, expect, it } from 'vitest';
import type { CtBlueprint, CtProduct } from '../../../src/lib/server/prices/cardtrader-client.ts';
import {
	mapToPrintings,
	minimaOf,
	toCardTraderLang,
	toScryfallLang,
	type CtMinimum,
	type PrintingKey
} from '../../../src/lib/server/prices/cardtrader.ts';

const offer = (over: Partial<CtProduct> = {}): CtProduct => ({
	blueprintId: 10,
	priceCents: 100,
	currency: 'EUR',
	quantity: 1,
	graded: false,
	onVacation: false,
	condition: 'Near Mint',
	language: 'it',
	foil: false,
	signed: false,
	altered: false,
	zero: false,
	seller: { id: 1, username: 'shop', country: 'IT', pro: false },
	...over
});

const italianPlain = { language: 'it', foil: false };

describe('minimaOf', () => {
	it('takes the cheapest admitted offer, and the cheapest one through CardTrader Zero', () => {
		expect(
			minimaOf(
				[
					offer({ priceCents: 300, zero: true }),
					offer({ priceCents: 120 }),
					offer({ priceCents: 250, condition: 'Mint', zero: true })
				],
				italianPlain
			)
		).toEqual({ min: 120, minZero: 250, count: 3 });
	});

	it('ignores signed, altered, graded, on vacation, sold out and worse than Near Mint', () => {
		const rejected = [
			offer({ priceCents: 1, signed: true }),
			offer({ priceCents: 2, altered: true }),
			offer({ priceCents: 3, graded: true }),
			offer({ priceCents: 4, onVacation: true }),
			offer({ priceCents: 5, quantity: 0 }),
			offer({ priceCents: 6, condition: 'Slightly Played' }),
			offer({ priceCents: 7, condition: 'Poor' }),
			offer({ priceCents: 8, condition: null })
		];
		expect(minimaOf([...rejected, offer({ priceCents: 90 })], italianPlain)).toEqual({
			min: 90,
			minZero: null,
			count: 1
		});
	});

	it('ignores other languages, the other finish and other currencies', () => {
		expect(
			minimaOf(
				[
					offer({ priceCents: 1, language: 'en' }),
					offer({ priceCents: 2, foil: true }),
					offer({ priceCents: 3, currency: 'USD' }),
					offer({ priceCents: 40 })
				],
				italianPlain
			)
		).toEqual({ min: 40, minZero: null, count: 1 });
	});

	it('has no minimum when only damaged copies are on sale', () => {
		expect(minimaOf([offer({ condition: 'Played' })], italianPlain)).toEqual({
			min: null,
			minZero: null,
			count: 0
		});
		expect(minimaOf([], italianPlain)).toEqual({ min: null, minZero: null, count: 0 });
	});
});

describe('language codes', () => {
	it('round-trips every Scryfall language Magic is printed in', () => {
		for (const lang of ['en', 'it', 'de', 'fr', 'es', 'pt', 'ja', 'ko', 'ru', 'zhs', 'zht']) {
			const ct = toCardTraderLang(lang);
			expect(ct, lang).not.toBeNull();
			expect(toScryfallLang(ct!)).toBe(lang);
		}
	});

	it('is null for unknown codes', () => {
		expect(toCardTraderLang('ph')).toBeNull();
		expect(toScryfallLang('xx')).toBeNull();
	});
});

describe('mapToPrintings', () => {
	const EN = '00000000-0000-4000-8000-000000000001';
	const IT = '00000000-0000-4000-8000-000000000002';
	const printings: PrintingKey[] = [
		{ id: EN, set: 'm10', cn: '146', lang: 'en' },
		{ id: IT, set: 'm10', cn: '146', lang: 'it' }
	];
	const printingsById = new Map(printings.map((p) => [p.id, p]));
	const printingBySetCnLang = new Map(printings.map((p) => [`${p.set}|${p.cn}|${p.lang}`, p.id]));
	const blueprint = (id: number, scryfallId: string | null): CtBlueprint => ({
		id,
		expansionId: 1,
		name: 'Lightning Bolt',
		version: null,
		scryfallId,
		cardMarketIds: []
	});
	const blueprints = new Map([
		[10, blueprint(10, EN)],
		[11, blueprint(11, null)],
		[12, blueprint(12, '00000000-0000-4000-8000-0000000000ff')]
	]);
	const minimum = (over: Partial<CtMinimum>): CtMinimum => ({
		blueprintId: 10,
		lang: 'en',
		foil: false,
		min: 100,
		minZero: null,
		count: 1,
		...over
	});

	it('puts each language on the printing of the same set, number and language', () => {
		const { rows, skipped } = mapToPrintings(
			[minimum({ lang: 'en', min: 150 }), minimum({ lang: 'it', min: 90, foil: true })],
			blueprints,
			printingsById,
			printingBySetCnLang
		);
		expect(rows).toEqual([
			{ ...minimum({ lang: 'en', min: 150 }), printingId: EN },
			{ ...minimum({ lang: 'it', min: 90, foil: true }), printingId: IT }
		]);
		expect(skipped).toEqual({
			noScryfallId: 0,
			unknownScryfallId: 0,
			noPrintingInLang: 0,
			merged: 0
		});
	});

	it('merges blueprints that land on the same printing and finish, keeping the cheapest', () => {
		const twin = new Map([...blueprints, [13, blueprint(13, EN)]]);
		const { rows, skipped } = mapToPrintings(
			[
				minimum({ blueprintId: 10, min: 150, minZero: 200, count: 2 }),
				minimum({ blueprintId: 13, min: 120, minZero: null, count: 1 }),
				minimum({ blueprintId: 13, min: null, count: 0, foil: true })
			],
			twin,
			printingsById,
			printingBySetCnLang
		);
		expect(rows).toEqual([
			{ ...minimum({ blueprintId: 13, min: 120, minZero: 200, count: 3 }), printingId: EN },
			{ ...minimum({ blueprintId: 13, min: null, count: 0, foil: true }), printingId: EN }
		]);
		expect(skipped.merged).toBe(1);
	});

	it('never puts a price on another language, and counts what it drops', () => {
		const { rows, skipped } = mapToPrintings(
			[
				minimum({ lang: 'de' }), // no German printing of m10 146
				minimum({ blueprintId: 11 }),
				minimum({ blueprintId: 12 }),
				minimum({ blueprintId: 99 }) // blueprint not exported: counted as no Scryfall id
			],
			blueprints,
			printingsById,
			printingBySetCnLang
		);
		expect(rows).toEqual([]);
		expect(skipped).toEqual({
			noScryfallId: 2,
			unknownScryfallId: 1,
			noPrintingInLang: 1,
			merged: 0
		});
	});
});
