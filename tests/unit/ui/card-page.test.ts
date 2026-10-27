import { describe, expect, it } from 'vitest';
import type { CardPageDetail } from '#lib/server/pages/card.ts';
import {
	displayName,
	externalLinks,
	faceViews,
	legalityRows,
	rarityKey
} from '#lib/ui/card-page.ts';

const face = (name: string, text: string) => ({
	name,
	manaCost: '',
	typeLine: 'Instant',
	text,
	colors: []
});

const make = (over: Record<string, unknown>, printing: Record<string, unknown>) =>
	({
		name: 'Fire // Ice',
		typeLine: 'Instant // Instant',
		faces: [face('Fire', 'Fire text'), face('Ice', 'Ice text')],
		...over,
		printing: {
			lang: 'it',
			printedName: null,
			printedTypeLine: null,
			printedText: null,
			scryfallUri: 'https://scryfall.com/x',
			...printing
		}
	}) as unknown as CardPageDetail;

describe('faceViews', () => {
	it('aligns printed fields with each face of a multi-face card', () => {
		const views = faceViews(
			make(
				{},
				{
					printedName: 'Fuoco // Ghiaccio',
					printedTypeLine: 'Istantaneo // Istantaneo',
					printedText: 'Testo del fuoco\n//\nTesto del ghiaccio'
				}
			)
		);
		expect(views.map((v) => v.printed?.name)).toEqual(['Fuoco', 'Ghiaccio']);
		expect(views.map((v) => v.printed?.text)).toEqual(['Testo del fuoco', 'Testo del ghiaccio']);
		expect(views.map((v) => v.oracle.text)).toEqual(['Fire text', 'Ice text']);
	});

	it('puts text that does not split into one part per face on the first face', () => {
		const views = faceViews(
			make({}, { printedName: 'Fuoco // Ghiaccio', printedText: 'Solo uno' })
		);
		expect(views.map((v) => v.printed?.text)).toEqual(['Solo uno', null]);
	});

	it('has no printed text for English printings or when the printing has none', () => {
		expect(
			faceViews(make({}, { lang: 'en', printedText: 'ignored' })).every((v) => !v.printed)
		).toBe(true);
		expect(faceViews(make({}, {})).every((v) => !v.printed)).toBe(true);
	});
});

describe('displayName', () => {
	it('falls back to the English name when the printing has no printed name', () => {
		expect(displayName(make({}, { printedName: 'Fuoco // Ghiaccio' }))).toBe('Fuoco // Ghiaccio');
		expect(displayName(make({}, {}))).toBe('Fire // Ice');
	});
});

describe('legalityRows', () => {
	it('lists every format, popular ones first, and treats unknown statuses as not legal', () => {
		const rows = legalityRows({
			zebra: 'legal',
			commander: 'banned',
			modern: 'restricted',
			x: '?'
		});
		expect(rows.map((r) => r.format)).toEqual(['modern', 'commander', 'x', 'zebra']);
		expect(rows.find((r) => r.format === 'x')?.status).toBe('not_legal');
		expect(rows[0].status).toBe('restricted');
	});
});

describe('externalLinks and rarityKey', () => {
	it('searches Cardmarket and CardTrader by the encoded English name and keeps the Scryfall link', () => {
		const links = externalLinks(make({ name: 'Jace, the Mind Sculptor' }, {}), 'it');
		expect(links.scryfall).toBe('https://scryfall.com/x');
		expect(links.cardmarket).toBe(
			'https://www.cardmarket.com/it/Magic/Products/Search?searchString=Jace%2C%20the%20Mind%20Sculptor'
		);
		expect(links.cardtrader).toBe(
			'https://www.cardtrader.com/search?q=Jace%2C%20the%20Mind%20Sculptor'
		);
	});

	it('names rarities by rank, unknown ranks as special', () => {
		expect([0, 1, 2, 3, 4, 5, 9].map(rarityKey)).toEqual([
			'common',
			'uncommon',
			'rare',
			'mythic',
			'special',
			'bonus',
			'special'
		]);
	});
});
