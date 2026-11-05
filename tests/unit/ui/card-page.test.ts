import { describe, expect, it } from 'vitest';
import type { CardPageDetail } from '#lib/server/pages/card.ts';
import {
	displayName,
	externalLinks,
	faceViews,
	allPrintingsPath,
	legalityRows,
	printingRows,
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
	it('keeps the Scryfall link (shop links come from the server, see shopLinks)', () => {
		const links = externalLinks(make({ name: 'Jace, the Mind Sculptor' }, {}));
		expect(links).toEqual({ scryfall: 'https://scryfall.com/x' });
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

const row = (id: number) => ({
	id: `p${id}`,
	set: 'set',
	cn: String(id),
	lang: 'en',
	rarityRank: 0,
	released: '2020-01-01',
	eur: 1,
	usd: 2,
	cm: 0.5,
	ct: null,
	image: id === 3 ? null : { normal: `https://cards.scryfall.io/normal/front/${id}.jpg` },
	promo: false,
	digital: false
});

describe('printingRows', () => {
	const all = Array.from({ length: 250 }, (_, i) => row(i));

	it('keeps at most `limit` rows, the current printing first and the rest in the given (newest first) order', () => {
		const { rows, total } = printingRows(all, 'p200', 100);
		expect(total).toBe(250);
		expect(rows).toHaveLength(100);
		expect(rows[0].id).toBe('p200');
		expect(rows.slice(1).map((r) => r.id)).toEqual(
			all
				.filter((r) => r.id !== 'p200')
				.slice(0, 99)
				.map((r) => r.id)
		);
	});

	it('keeps only the fields the table uses', () => {
		const { rows } = printingRows(all, 'p0', 100);
		expect(Object.keys(rows[0]).sort()).toEqual([
			'cm',
			'cn',
			'ct',
			'eur',
			'id',
			'image',
			'lang',
			'rarityRank',
			'released',
			'set',
			'usd'
		]);
	});

	it('carries the normal front image URL, or null', () => {
		const { rows } = printingRows(
			[...all.slice(0, 5), { ...row(9), image: { normal: 'n.jpg', back: 'b.jpg' } }],
			'p0',
			100
		);
		expect(rows.find((r) => r.id === 'p0')?.image).toBe(
			'https://cards.scryfall.io/normal/front/0.jpg'
		);
		expect(rows.find((r) => r.id === 'p3')?.image).toBeNull();
		expect(rows.find((r) => r.id === 'p9')?.image).toBe('n.jpg');
	});

	it('returns every printing, in order, when there are fewer than the limit', () => {
		const { rows, total } = printingRows(all.slice(0, 5), 'p3', 100);
		expect(total).toBe(5);
		expect(rows.map((r) => r.id)).toEqual(['p3', 'p0', 'p1', 'p2', 'p4']);
	});
});

describe('allPrintingsPath', () => {
	it('searches every printing of the English name, newest first', () => {
		const path = allPrintingsPath('Jace, the "Mind" Sculptor');
		const url = new URL(path, 'http://x');
		expect(url.pathname).toBe('/search');
		expect(url.searchParams.get('q')).toBe(
			'!"Jace, the \\"Mind\\" Sculptor" unique:prints order:released dir:desc'
		);
	});
});
