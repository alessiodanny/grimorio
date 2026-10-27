import { describe, expect, it } from 'vitest';
import type { CardPageDetail } from '#lib/server/pages/card.ts';
import { cardMeta, pageMeta } from '#lib/ui/seo.ts';

const printing = {
	id: 'p1',
	set: 'tle',
	cn: '32',
	lang: 'it',
	rarityRank: 0,
	year: 2025,
	released: '2025-11-01',
	artistNorm: null,
	eur: 0.1,
	usd: 0.2,
	image: { normal: 'https://img.example/front.jpg', back: 'https://img.example/back.jpg' },
	promo: false,
	digital: false,
	highres: true,
	hidden: false,
	artist: 'Ryan Pancoast',
	rarity: 'common',
	scryfallUri: 'https://scryfall.com/card/tle/32/it/fulmine',
	printedName: 'Fulmine',
	printedTypeLine: 'Istantaneo',
	printedText: 'Il Fulmine infligge 3 danni a qualsiasi bersaglio.'
};

const detail = {
	oracleId: 'o1',
	name: 'Lightning Bolt',
	layout: 'normal',
	manaCost: '{R}',
	cmc: 1,
	typeLine: 'Instant',
	colors: ['R'],
	colorIdentity: ['R'],
	power: null,
	toughness: null,
	reserved: false,
	edhrecRank: null,
	faces: [
		{
			name: 'Lightning Bolt',
			manaCost: '{R}',
			typeLine: 'Instant',
			text: 'Lightning Bolt deals 3 damage to any target.',
			colors: ['R']
		}
	],
	legalities: {},
	localized: [],
	printings: [],
	rulings: [],
	printing
} as CardPageDetail;

const BASE = 'https://tapped.example';

describe('cardMeta', () => {
	it('titles the page with the printed name in the page language and links both locales', () => {
		const meta = cardMeta(detail, 'it', BASE);
		expect(meta.title).toBe('Fulmine — Tapped');
		expect(meta.alternates).toEqual({
			it: 'https://tapped.example/it/card/tle/32/it',
			en: 'https://tapped.example/en/card/tle/32/it'
		});
		expect(meta.ogImage).toBe('https://img.example/front.jpg');
		expect(meta.url).toBe('https://tapped.example/it/card/tle/32/it');
		expect(cardMeta(detail, 'en', BASE).url).toBe('https://tapped.example/en/card/tle/32/it');
	});

	it('describes the card with the type line and the text of the printing', () => {
		const { description } = cardMeta(detail, 'it', BASE);
		expect(description).toContain('Istantaneo');
		expect(description).toContain('Il Fulmine infligge 3 danni');
	});

	it('uses the English name, type and oracle text for an English printing, without a language segment', () => {
		const english = {
			...detail,
			printing: {
				...printing,
				lang: 'en',
				printedName: null,
				printedTypeLine: null,
				printedText: null
			}
		} as CardPageDetail;
		const meta = cardMeta(english, 'en', BASE);
		expect(meta.title).toBe('Lightning Bolt — Tapped');
		expect(meta.description).toContain('Instant');
		expect(meta.description).toContain('deals 3 damage');
		expect(meta.alternates.en).toBe('https://tapped.example/en/card/tle/32');
	});

	it('truncates long text to about 150 characters, without newlines', () => {
		const long = {
			...detail,
			printing: { ...printing, printedText: `${'parola '.repeat(60)}\nfine` }
		} as CardPageDetail;
		const { description } = cardMeta(long, 'it', BASE);
		expect(description).not.toMatch(/\n/);
		expect(description.length).toBeLessThanOrEqual('Istantaneo — '.length + 152);
		expect(description.endsWith('…')).toBe(true);
	});

	it('falls back to the site image and encodes odd collector numbers', () => {
		const odd = {
			...detail,
			printing: { ...printing, image: null, cn: '1★', lang: 'en' }
		} as CardPageDetail;
		const meta = cardMeta(odd, 'en', BASE);
		expect(meta.ogImage).toBe('https://tapped.example/og.png');
		expect(meta.alternates.it).toBe('https://tapped.example/it/card/tle/1%E2%98%85');
	});
});

describe('pageMeta', () => {
	it('links the page in both locales and marks the current one', () => {
		const meta = pageMeta('/sets', 'it', BASE, {
			title: 'Espansioni – Tapped',
			description: 'Elenco'
		});
		expect(meta).toEqual({
			title: 'Espansioni – Tapped',
			description: 'Elenco',
			ogImage: 'https://tapped.example/og.png',
			url: 'https://tapped.example/it/sets',
			alternates: {
				it: 'https://tapped.example/it/sets',
				en: 'https://tapped.example/en/sets'
			}
		});
	});

	it('maps the home to /it and /en and keeps a query string', () => {
		const home = pageMeta('/', 'en', BASE, { title: 'G', description: 'd' });
		expect(home.alternates).toEqual({
			it: 'https://tapped.example/it',
			en: 'https://tapped.example/en'
		});
		expect(home.url).toBe('https://tapped.example/en');
		expect(pageMeta('/sets/tle?page=2', 'en', BASE, { title: 't', description: 'd' }).url).toBe(
			'https://tapped.example/en/sets/tle?page=2'
		);
	});
});
