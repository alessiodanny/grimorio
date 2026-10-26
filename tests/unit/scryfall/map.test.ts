import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
	mapOracle,
	mapPriceSnapshot,
	mapPrinting,
	mapRuling,
	mapSet
} from '#lib/server/scryfall/map';

const read = (f: string) => JSON.parse(readFileSync(`tests/fixtures/mini/${f}`, 'utf8')) as any[]; // eslint-disable-line @typescript-eslint/no-explicit-any
const oracle = read('oracle_cards.json');
const prints = read('all_cards.json');
const byName = (n: string) => oracle.find((c) => c.name === n)!;

describe('mapOracle', () => {
	it('maps a single-face card', () => {
		const row = mapOracle(byName('Lightning Bolt'));
		expect(row).toMatchObject({
			name: 'Lightning Bolt',
			manaCost: '{R}',
			cmc: 1,
			typeLine: 'Instant',
			colors: ['R'],
			colorIdentity: ['R'],
			layout: 'normal',
			reserved: false,
			cardFaces: null
		});
		expect(row.oracleText).toMatch(/3 damage/);
		expect(row.legalities).toMatchObject({
			modern: 'legal',
			legacy: 'legal',
			standard: 'not_legal'
		});
		expect(row.data).toBe(byName('Lightning Bolt'));
		expect(row.contentWarning).toBe(false);
		expect(mapOracle({ ...byName('Lightning Bolt'), content_warning: true }).contentWarning).toBe(
			true
		);
	});

	it('maps a split card: name "A // B", faces populated', () => {
		const row = mapOracle(byName('Fire // Ice'));
		expect(row.name).toBe('Fire // Ice');
		expect(row.cardFaces).toHaveLength(2);
		// Scryfall does provide a top-level cost for split cards
		expect(row.manaCost).toBe('{1}{R} // {1}{U}');
		expect(row.colors).toEqual(['R', 'U']);
	});

	it('maps a land with an empty mana cost to null', () => {
		expect(mapOracle(byName('Forest')).manaCost).toBeNull();
	});

	it('maps a transform card using face data where the top level is empty', () => {
		const row = mapOracle(byName('Delver of Secrets // Insectile Aberration'));
		expect(row.layout).toBe('transform');
		expect(byName('Delver of Secrets // Insectile Aberration').mana_cost).toBeUndefined();
		expect(row.manaCost).toBeNull();
		expect(row.cardFaces).toHaveLength(2);
		expect(row.colors).toEqual(['U']);
		expect(row.oracleText).toContain('//');
	});

	it('keeps power and toughness as text, and null when absent', () => {
		expect(mapOracle(byName('Bonecrusher Giant // Stomp')).power).toBe('4');
		expect(mapOracle(byName('Delver of Secrets // Insectile Aberration')).power).toBeNull();
		expect(mapOracle(byName('Ornithopter')).power).toBe('0');
		expect(mapOracle(byName('Sol Ring')).power).toBeNull();
		expect(mapOracle(byName('Tarmogoyf')).power).toBe('*');
	});
});

describe('mapPrinting', () => {
	const bolt = prints.filter((p) => p.name === 'Lightning Bolt');

	it('English printing has no printed_name', () => {
		const en = bolt.find((p) => p.lang === 'en')!;
		const row = mapPrinting(en);
		expect(row.id).toBe(en.id);
		expect(row.oracleId).toBe(en.oracle_id);
		expect(row.setCode).toBe(en.set);
		expect(row.printedName).toBeNull();
		expect(row.imageUris).toHaveLength(1);
		expect(row.imageUris![0]).toHaveProperty('normal');
		expect(row.finishes).toEqual(en.finishes);
	});

	it('Italian printing has printed_name', () => {
		const it_ = bolt.find((p) => p.lang === 'it')!;
		expect(mapPrinting(it_).printedName).toBe('Fulmine');
		expect(mapPrinting(it_).lang).toBe('it');
	});

	it('Japanese printing keeps non-latin printed_name', () => {
		const ja = bolt.find((p) => p.lang === 'ja')!;
		expect(mapPrinting(ja).printedName).toBe('稲妻');
	});

	it('double-faced card has one image set per face, single-faced exactly one', () => {
		const dfc = prints.find((p) => p.layout === 'transform' && !p.image_uris)!;
		expect(mapPrinting(dfc).imageUris).toHaveLength(2);
		const split = prints.find((p) => p.name === 'Fire // Ice')!;
		expect(mapPrinting(split).imageUris).toHaveLength(1);
		expect(mapPrinting(prints.find((p) => p.name === 'Sol Ring')!).imageUris).toHaveLength(1);
	});

	it('joins printed names from faces with " // " when only faces carry them', () => {
		const synthetic = {
			id: '00000000-0000-4000-8000-000000000001',
			oracle_id: '00000000-0000-4000-8000-000000000002',
			set: 'tst',
			collector_number: '1',
			lang: 'it',
			rarity: 'common',
			released_at: '2020-01-01',
			finishes: ['nonfoil'],
			card_faces: [
				{
					printed_name: 'Davanti',
					printed_type_line: 'Creatura',
					printed_text: 'A',
					image_uris: { small: 's1', normal: 'n1', large: 'l1', art_crop: 'a1' }
				},
				{
					printed_name: 'Dietro',
					printed_type_line: 'Creatura',
					printed_text: 'B',
					image_uris: { small: 's2', normal: 'n2', large: 'l2', art_crop: 'a2' }
				}
			]
		};
		const row = mapPrinting(synthetic);
		expect(row.printedName).toBe('Davanti // Dietro');
		expect(row.printedTypeLine).toBe('Creatura // Creatura');
		expect(row.printedText).toBe('A\n//\nB');
		expect(row.imageUris).toEqual([
			{ small: 's1', normal: 'n1', large: 'l1', art_crop: 'a1' },
			{ small: 's2', normal: 'n2', large: 'l2', art_crop: 'a2' }
		]);
		expect(row.promo).toBe(false);
		expect(row.cardmarketId).toBeNull();
	});

	it('imageUris is null when the card has no images', () => {
		const row = mapPrinting({
			id: 'a',
			oracle_id: 'b',
			set: 's',
			collector_number: '1',
			lang: 'en',
			rarity: 'common',
			released_at: '2020-01-01',
			finishes: []
		});
		expect(row.imageUris).toBeNull();
	});

	it('cardmarket_id and tcgplayer_id come through', () => {
		const withIds = prints.find((p) => p.cardmarket_id != null)!;
		expect(mapPrinting(withIds).cardmarketId).toBe(withIds.cardmarket_id);
		const tcg = prints.find((p) => p.tcgplayer_id != null)!;
		expect(mapPrinting(tcg).tcgplayerId).toBe(tcg.tcgplayer_id);
	});

	it('maps promo types and the flavor name (top level, else joined from the faces)', () => {
		const { promo_types: _drop, ...plain } = prints[0];
		void _drop;
		expect(mapPrinting(plain)).toMatchObject({ promoTypes: [], flavorName: null });
		const row = mapPrinting({
			...prints[0],
			promo_types: ['playtest'],
			flavor_name: 'Zinogre, Lord of Lightning'
		});
		expect(mapPrinting({ ...prints[0], booster: true }).booster).toBe(true);
		expect(mapPrinting({ ...prints[0], booster: undefined }).booster).toBe(false);
		expect(row).toMatchObject({
			promoTypes: ['playtest'],
			flavorName: 'Zinogre, Lord of Lightning'
		});
		const faces = mapPrinting({
			...prints[0],
			card_faces: [{ flavor_name: 'A' }, { flavor_name: 'B' }]
		});
		expect(faces.flavorName).toBe('A // B');
	});

	it('maps the boolean flags', () => {
		const row = mapPrinting({
			...prints[0],
			promo: true,
			digital: true,
			full_art: true,
			textless: true,
			highres_image: true
		});
		expect(row).toMatchObject({
			promo: true,
			digital: true,
			fullArt: true,
			textless: true,
			highresImage: true
		});
	});
});

describe('mapPriceSnapshot', () => {
	it('converts price strings to numbers', () => {
		const snap = mapPriceSnapshot(
			{
				id: 'abc',
				prices: {
					usd: '1.50',
					usd_foil: '3.00',
					usd_etched: null,
					eur: '1.20',
					eur_foil: null,
					tix: '0.02'
				}
			},
			'2026-10-01'
		);
		expect(snap).toEqual({
			printingId: 'abc',
			date: '2026-10-01',
			usd: 1.5,
			usdFoil: 3,
			usdEtched: null,
			eur: 1.2,
			eurFoil: null,
			tix: 0.02
		});
	});

	it('returns null when every price is null', () => {
		const prices = {
			usd: null,
			usd_foil: null,
			usd_etched: null,
			eur: null,
			eur_foil: null,
			tix: null
		};
		expect(mapPriceSnapshot({ id: 'abc', prices }, '2026-10-01')).toBeNull();
		expect(mapPriceSnapshot({ id: 'abc' }, '2026-10-01')).toBeNull();
	});
});

describe('mapSet', () => {
	it('maps a set', () => {
		const sets = read('sets.json');
		const raw = sets.find((s) => s.code === prints[0].set)!;
		const row = mapSet(raw);
		expect(row.code).toBe(raw.code);
		expect(row.name).toBe(raw.name);
		expect(row.setType).toBe(raw.set_type);
		expect(row.cardCount).toBe(raw.card_count);
		expect(row.iconSvgUri).toBe(raw.icon_svg_uri);
		expect(row.parentSetCode).toBe(raw.parent_set_code ?? null);
	});
});

describe('mapRuling', () => {
	it('maps a ruling', () => {
		const raw = read('rulings.json')[0];
		expect(mapRuling(raw)).toEqual({
			oracleId: raw.oracle_id,
			source: raw.source,
			publishedAt: raw.published_at,
			comment: raw.comment
		});
	});
});

describe('fixtures', () => {
	it('the mini bulk maps cleanly and is referentially consistent', () => {
		const oracleIds = new Set(oracle.map((c) => mapOracle(c).oracleId));
		expect(oracleIds.size).toBe(50);
		const keys = new Set<string>();
		for (const p of prints) {
			const row = mapPrinting(p);
			expect(oracleIds.has(row.oracleId)).toBe(true);
			keys.add(`${row.setCode}/${row.collectorNumber}/${row.lang}`);
		}
		expect(keys.size).toBe(prints.length);
		const setCodes = new Set(read('sets.json').map((s) => mapSet(s).code));
		expect(prints.every((p) => setCodes.has(p.set))).toBe(true);
		expect(read('rulings.json').every((r) => oracleIds.has(mapRuling(r).oracleId))).toBe(true);
	});

	it('has at least 5 cards with Italian, Japanese and Korean printings', () => {
		const langsByOracle = new Map<string, Set<string>>();
		for (const p of prints) {
			langsByOracle.set(p.oracle_id, (langsByOracle.get(p.oracle_id) ?? new Set()).add(p.lang));
		}
		const full = [...langsByOracle.values()].filter((l) =>
			['it', 'ja', 'ko'].every((x) => l.has(x))
		);
		expect(full.length).toBeGreaterThanOrEqual(5);
	});

	it('the bench set has 2000 mappable cards', () => {
		const bench = JSON.parse(readFileSync('tests/fixtures/bench-2000.json', 'utf8')) as any[]; // eslint-disable-line @typescript-eslint/no-explicit-any
		expect(bench).toHaveLength(2000);
		for (const c of bench) expect(mapPrinting(c).id).toBeTruthy();
	});
});
