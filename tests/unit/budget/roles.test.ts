import { describe, expect, it } from 'vitest';
import { rolesOf } from '../../../src/lib/budget/roles.ts';

/** Rules text as the index keeps it: lowercase, without reminder text. */
const text = (s: string) => s.toLowerCase();

describe('rolesOf', () => {
	it.each([
		[
			'Swords to Plowshares',
			'Exile target creature. Its controller gains life equal to its power.',
			['removal']
		],
		['Lightning Bolt', 'Lightning Bolt deals 3 damage to any target.', ['removal']],
		['Doom Blade', 'Destroy target nonblack creature.', ['removal']],
		['Diabolic Edict', 'Target player sacrifices a creature.', ['removal']],
		['Counterspell', 'Counter target spell.', ['counter']],
		[
			'Mana Drain',
			"Counter target spell. At the beginning of your next main phase, add an amount of {C} equal to that spell's mana value.",
			['counter', 'mana']
		],
		['Divination', 'Draw two cards.', ['draw']],
		[
			'Demonic Tutor',
			'Search your library for a card, put that card into your hand, then shuffle.',
			['tutor']
		],
		[
			'Cultivate',
			'Search your library for up to two basic land cards, reveal those cards, put one onto the battlefield tapped and the other into your hand, then shuffle.',
			['ramp']
		],
		['Sol Ring', '{T}: Add {C}{C}.', ['mana']],
		['Wrath of God', "Destroy all creatures. They can't be regenerated.", ['wipe']],
		[
			'Toxic Deluge',
			'As an additional cost to cast this spell, pay X life.\nAll creatures get -X/-X until end of turn.',
			['wipe']
		],
		['Naturalize', 'Destroy target artifact or enchantment.', ['artifact-removal']],
		['Unsummon', "Return target creature to its owner's hand.", ['bounce']],
		[
			'Duress',
			'Target opponent reveals their hand. You choose a noncreature, nonland card from it. That player discards that card.',
			['discard']
		],
		['Mind Rot', 'Target player discards two cards.', ['discard']],
		['Raise the Alarm', 'Create two 1/1 white Soldier creature tokens.', ['tokens']],
		[
			'Healing Salve',
			'Choose one —\n• Target player gains 3 life.\n• Prevent the next 3 damage that would be dealt to any target this turn.',
			['lifegain']
		],
		['Raise Dead', 'Return target creature card from your graveyard to your hand.', ['recursion']],
		[
			'Heroic Intervention',
			'Permanents you control gain hexproof and indestructible until end of turn.',
			['protection']
		],
		['Giant Growth', 'Target creature gets +3/+3 until end of turn.', ['pump']],
		[
			"Ajani's Pridemate",
			"Whenever you gain life, put a +1/+1 counter on Ajani's Pridemate.",
			['counters']
		],
		['Viscera Seer', 'Sacrifice a creature: Scry 1.', ['sacrifice']],
		['Thought Scour', 'Target player mills two cards.\nDraw a card.', ['draw', 'mill']],
		[
			'Bojuka Bog',
			"Bojuka Bog enters tapped.\nWhen Bojuka Bog enters, exile target player's graveyard.\n{T}: Add {B}.",
			['mana', 'graveyard-hate']
		]
	])('%s', (_name, rules, roles) => {
		expect(rolesOf(text(rules))).toEqual(roles);
	});

	it('does not take a land search for a tutor, nor a creature that only has a body', () => {
		expect(
			rolesOf(
				text(
					'Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.'
				)
			)
		).toEqual(['ramp']);
		// fetch lands name the land types, not the word "land"
		expect(
			rolesOf(
				text(
					'{T}, Pay 1 life, Sacrifice Verdant Catacombs: Search your library for a Swamp or Forest card, put it onto the battlefield, then shuffle.'
				)
			)
		).toEqual(['ramp']);
		expect(rolesOf(text('Flying'))).toEqual([]);
	});

	it('finds an overrun with other words in between', () => {
		expect(
			rolesOf(
				text(
					'When Craterhoof Behemoth enters, creatures you control gain trample and get +X/+X until end of turn, where X is the number of creatures you control.'
				)
			)
		).toEqual(['pump']);
	});
});
