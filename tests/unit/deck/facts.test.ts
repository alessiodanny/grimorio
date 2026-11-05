import { describe, expect, it } from 'vitest';
import {
	cardFacts,
	copyLimitOf,
	pairingOf,
	parseTypeLine
} from '../../../src/lib/server/deck/facts.ts';
import { buildMiniIndex, miniPrices } from '../search/mini-index.ts';

const index = buildMiniIndex(miniPrices());
const byName = (name: string) => index.cards.find((c) => c.name === name)!;
const facts = (name: string, printingId: string | null = null) =>
	cardFacts(index, byName(name).oracleId, printingId)!;

describe('parseTypeLine', () => {
	it('splits types, supertypes and subtypes', () => {
		expect(parseTypeLine('Legendary Creature — Phyrexian Angel Horror')).toEqual({
			types: ['creature'],
			supertypes: ['legendary'],
			subtypes: ['phyrexian', 'angel', 'horror']
		});
		expect(parseTypeLine('Basic Land — Forest')).toEqual({
			types: ['land'],
			supertypes: ['basic'],
			subtypes: ['forest']
		});
		expect(parseTypeLine('Kindred Instant — Elf').types).toEqual(['instant']);
		expect(parseTypeLine('Legendary Enchantment — Background').subtypes).toEqual(['background']);
	});
});

describe('rules text', () => {
	it('reads copy limits', () => {
		expect(copyLimitOf('A deck can have any number of cards named Relentless Rats.')).toBe(
			Infinity
		);
		expect(copyLimitOf('A deck can have up to seven cards named Seven Dwarves.')).toBe(7);
		expect(copyLimitOf('Flying')).toBeNull();
	});

	it('reads the pairing abilities of commanders', () => {
		expect(pairingOf('Partner (You can have two commanders if both have partner.)')).toEqual({
			pairing: ['partner'],
			partnerWith: null
		});
		expect(pairingOf('Flying\nPartner with Proud Mentor (When this creature enters…)')).toEqual({
			pairing: ['partner-with'],
			partnerWith: 'Proud Mentor'
		});
		expect(
			pairingOf('Choose a Background (You can have a Background as a second commander.)').pairing
		).toEqual(['choose-background']);
		expect(pairingOf("Doctor's companion (You can have two commanders if …)").pairing).toEqual([
			'doctors-companion'
		]);
		expect(pairingOf('Friends forever').pairing).toEqual(['friends-forever']);
		expect(pairingOf('Partners in crime are fun.').pairing).toEqual([]);
	});
});

describe('cardFacts', () => {
	it('describes a legendary creature that can lead a deck', () => {
		const atraxa = facts("Atraxa, Praetors' Voice");
		expect(atraxa).toMatchObject({
			types: ['creature'],
			supertypes: ['legendary'],
			identity: 'WUBG',
			canBeCommander: true,
			copyLimit: null,
			cmc: 4
		});
		expect(atraxa.legalities.commander).toBe('legal');
	});

	it('describes lands, double-faced cards and non-creature legends', () => {
		expect(facts('Forest')).toMatchObject({
			types: ['land'],
			supertypes: ['basic'],
			producedMana: ['G']
		});
		expect(facts('Delver of Secrets // Insectile Aberration')).toMatchObject({
			types: ['creature'],
			canBeCommander: false
		});
		expect(facts('Jace, the Mind Sculptor')).toMatchObject({
			types: ['planeswalker'],
			canBeCommander: false
		});
		expect(facts('Mox Opal').canBeCommander).toBe(false);
	});

	it('takes the price of the chosen printing, else the cheapest paper one', () => {
		const card = byName('Lightning Bolt');
		const paper = card.printings.filter((p) => !p.digital);
		const cms = paper.map((p) => p.cm).filter((v): v is number => v !== null);
		const cheapest = facts('Lightning Bolt');
		expect(cheapest.priceCm).toBe(cms.length ? Math.min(...cms) : null);
		const chosen = card.printings.find((p) => p.cm !== null)!;
		const f = facts('Lightning Bolt', chosen.id);
		expect(f.priceCm).toBe(chosen.cm);
		expect(f.printing).toEqual({
			id: chosen.id,
			set: chosen.set,
			cn: chosen.cn,
			lang: chosen.lang
		});
	});

	it('is null for cards no longer in the index', () => {
		expect(cardFacts(index, '00000000-0000-4000-8000-000000000000', null)).toBeNull();
	});
});

describe('priceTrend', () => {
	const up = { direction: 'up' as const, change: 0.2, days: 30, source: 'cardmarket' as const };
	const down = {
		direction: 'down' as const,
		change: -0.3,
		days: 30,
		source: 'cardmarket' as const
	};
	const plainIndex = buildMiniIndex();
	const bolt = plainIndex.cards.find((c) => c.name === 'Lightning Bolt')!;
	const [cheap, dear] = bolt.printings.filter((p) => !p.digital);
	const trendIndex = buildMiniIndex(
		new Map([
			[cheap.id, { eur: null, usd: null, cm: 1, priceTrend: up }],
			[dear.id, { eur: null, usd: null, cm: 2, priceTrend: down }]
		])
	);
	const trendFacts = (printingId: string | null) =>
		cardFacts(trendIndex, bolt.oracleId, printingId)!;

	it('priceTrend of the chosen printing', () =>
		expect(trendFacts(dear.id).priceTrend).toEqual(down));
	it('without a chosen printing, priceTrend of the cheapest paper printing', () => {
		expect(trendFacts(null).priceCm).toBe(1);
		expect(trendFacts(null).priceTrend).toEqual(up);
	});
});
