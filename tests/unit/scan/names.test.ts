import { describe, expect, it } from 'vitest';
import { normalize } from '#lib/query/normalize';
import { nameDistance } from '../../../src/lib/server/scan/names.ts';
import { makeCard, makeFace } from '../query/fixtures.ts';
import { localized } from './helpers.ts';

const bolt = makeCard({ name: 'Lightning Bolt', localized: [localized('it', 'Fulmine')] });
const delver = makeCard({
	name: 'Delver of Secrets // Insectile Aberration',
	faces: [makeFace({ name: 'Delver of Secrets' }), makeFace({ name: 'Insectile Aberration' })]
});
const opt = makeCard({ name: 'Opt' });
const solRing = makeCard({ name: 'Sol Ring' });

const distance = (read: string, card = bolt) => nameDistance(normalize(read), card);

describe('nameDistance', () => {
	it('tolerates reading mistakes', () => {
		expect(distance('Lightnig Bolt')).toBe(1);
		expect(distance('Lightning Boltz')).toBe(1);
		expect(distance('Sol Rnig', solRing)).toBe(1);
	});

	it('refuses another name', () => {
		expect(distance('Lightning Strike')).toBeNull();
		expect(distance('Ooze', opt)).toBeNull();
		expect(distance('Opt', opt)).toBe(0);
	});

	it('knows printed names and faces', () => {
		expect(distance('Fulmine')).toBe(0);
		expect(distance('Delver of Secrets', delver)).toBe(0);
		expect(distance('Insectile Aberration', delver)).toBe(0);
	});
});
