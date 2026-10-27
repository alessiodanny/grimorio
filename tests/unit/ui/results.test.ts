import { describe, expect, it } from 'vitest';
import { cardPath, shortType, smallImage } from '#lib/ui/results.ts';

describe('cardPath', () => {
	it('stampa inglese: /card/<set>/<cn>', () => {
		expect(cardPath({ set: 'lea', cn: '161', lang: 'en' })).toBe('/card/lea/161');
	});

	it('altre lingue: aggiunge /<lang>', () => {
		expect(cardPath({ set: 'neo', cn: '12', lang: 'ja' })).toBe('/card/neo/12/ja');
	});

	it('codifica i segmenti (numeri come 12★ o 3a/b)', () => {
		expect(cardPath({ set: 'mh3', cn: '12★', lang: 'en' })).toBe('/card/mh3/12%E2%98%85');
		expect(cardPath({ set: 'x', cn: '3a/b', lang: 'en' })).toBe('/card/x/3a%2Fb');
	});
});

describe('smallImage', () => {
	it('usa la variante small', () => {
		expect(smallImage('https://cards.scryfall.io/normal/front/a/b/ab.jpg?1')).toBe(
			'https://cards.scryfall.io/small/front/a/b/ab.jpg?1'
		);
	});
});

describe('shortType', () => {
	it('toglie i supertipi che non servono a riconoscere la carta', () => {
		expect(shortType('Legendary Creature — Elf Druid')).toBe('Creature — Elf Druid');
		expect(shortType('Basic Land — Forest')).toBe('Land — Forest');
		expect(shortType('Legendary Snow Artifact')).toBe('Artifact');
	});

	it('lavora faccia per faccia', () => {
		expect(shortType('Legendary Creature — Human // Legendary Enchantment')).toBe(
			'Creature — Human // Enchantment'
		);
	});

	it('lascia intatto il resto', () => {
		expect(shortType('Instant')).toBe('Instant');
		expect(shortType('')).toBe('');
	});
});
