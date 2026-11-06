import { describe, expect, it } from 'vitest';
import cards from '../../../fixtures/trial/mana-cards.json';
import { parseTypeLine } from '../../../../src/lib/server/deck/facts.ts';
import { manaRole } from '../../../../src/lib/deck/trial/mana.ts';
import type { ManaRole } from '../../../../src/lib/deck/trial/types.ts';
import type { ManaColor } from '../../../../src/lib/deck/types.ts';

/**
 * Real cards (front face, from the Scryfall import) and what the simulation must count them as
 * (spec fase 10 §6.4). The expectations are the contract: when a real card proves a rule wrong,
 * the rule changes, not the expectation.
 */
const ALL: ManaColor[] = ['W', 'U', 'B', 'R', 'G'];
const land = (colors: string[], tapped = false, fetch = false): ManaRole => ({
	kind: 'land',
	colors: colors as ManaColor[],
	tapped,
	fetch
});
const rock = (colors: string[], amount: number): ManaRole => ({
	kind: 'rock',
	colors: colors as ManaColor[],
	amount
});
const dork = (colors: string[], amount: number): ManaRole => ({
	kind: 'dork',
	colors: colors as ManaColor[],
	amount
});
const ramp = (lands: number): ManaRole => ({ kind: 'ramp', lands });
const NONE: ManaRole = { kind: 'none' };
const WUBRG = ['B', 'G', 'R', 'U', 'W'];

const EXPECTED: Record<string, ManaRole> = {
	Forest: land(['G']),
	'Command Tower': land(WUBRG),
	'Breeding Pool': land(['G', 'U']), // «If you don't»: not always tapped
	'Selesnya Guildgate': land(['G', 'W'], true),
	'Temple Garden': land(['G', 'W']),
	'Hinterland Harbor': land(['G', 'U']), // «unless»
	'Evolving Wilds': land(ALL, true, true),
	'Polluted Delta': land(ALL, false, true), // «an Island or Swamp card»
	'Fabled Passage': land(ALL, true, true),
	'Ancient Tomb': land(['C']), // lands always make 1 mana (said on the page)
	'Maze of Ith': land([]),
	'Sol Ring': rock(['C'], 2),
	'Arcane Signet': rock(WUBRG, 1),
	'Mind Stone': rock(['C'], 1),
	'Gilded Lotus': rock(WUBRG, 3),
	'Worn Powerstone': rock(['C'], 2), // enters tapped, counted from the turn it enters (said on the page)
	'Llanowar Elves': dork(['G'], 1),
	'Noble Hierarch': dork(['G', 'U', 'W'], 1), // «Add {G}, {W}, or {U}»: one of them
	'Obelisk of Esper': rock(['B', 'U', 'W'], 1),
	'Azorius Signet': rock(['U', 'W'], 1), // «{1}, {T}: Add {W}{U}»: two, less the one it costs
	'Birds of Paradise': dork(WUBRG, 1),
	'Rampant Growth': ramp(1),
	Cultivate: ramp(1),
	"Kodama's Reach": ramp(1),
	'Explosive Vegetation': ramp(2),
	'Three Visits': ramp(1), // «a Forest card»
	'Dark Ritual': NONE, // rituals do not count
	'Smothering Tithe': NONE, // «Add» only in the reminder text of the Treasure
	'Lightning Bolt': NONE,
	"Agadeem's Awakening": NONE // the land is the back face: the front is a sorcery
};

describe('manaRole on real cards', () => {
	it('covers every card of the fixture', () => {
		expect(cards.map((c) => c.name).sort()).toEqual(Object.keys(EXPECTED).sort());
	});

	for (const card of cards) {
		it(card.name, () => {
			const role = manaRole(
				{
					types: parseTypeLine(card.typeLine).types,
					text: card.text,
					producedMana: card.producedMana as ManaColor[]
				},
				ALL
			);
			expect(role).toEqual(EXPECTED[card.name]);
		});
	}
});

describe('manaRole', () => {
	it('fetch lands take the colours of the deck', () => {
		expect(
			manaRole(
				{
					types: ['land'],
					text: 'Search your library for a basic land card, put it onto the battlefield, then shuffle.',
					producedMana: []
				},
				['C']
			)
		).toEqual(land(['C'], false, true));
	});

	it('an older wording: «enters the battlefield tapped»', () => {
		expect(
			manaRole(
				{
					types: ['land'],
					text: 'Gate enters the battlefield tapped.\n{T}: Add {W} or {U}.',
					producedMana: ['U', 'W']
				},
				ALL
			)
		).toEqual(land(['U', 'W'], true));
	});
});
