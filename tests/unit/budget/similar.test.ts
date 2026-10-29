import { describe, expect, it } from 'vitest';
import { B, G, U } from '#lib/query/colors';
import {
	alternatives,
	buildBudgetModel,
	type AlternativeContext
} from '../../../src/lib/budget/similar.ts';
import { cardOf } from './helpers.ts';

const UB = U | B;
const ctx = (over: Partial<AlternativeContext> = {}): AlternativeContext => ({
	format: 'commander',
	identity: UB,
	inDeck: new Set(),
	copies: 1,
	...over
});

const counters = [
	cardOf('Mana Drain', { text: 'Counter target spell. Add {C}.', price: 30, identity: U }),
	cardOf('Counterspell', { text: 'Counter target spell.', price: 0.25, identity: U, rank: 16 }),
	cardOf('Cancel', { text: 'Counter target spell.', cmc: 3, price: 0.02, identity: U, rank: 2000 }),
	cardOf('Dissolve', { text: 'Counter target spell. Scry 1.', cmc: 3, price: 0.1, identity: U }),
	cardOf('Pricey Counter', { text: 'Counter target spell.', price: 20, identity: U }),
	cardOf('Green Counter', { text: 'Counter target spell.', price: 0.1, identity: G }),
	cardOf('Banned Counter', {
		text: 'Counter target spell.',
		price: 0.1,
		identity: U,
		legalities: { commander: 'banned' }
	}),
	cardOf('Big Counter', { text: 'Counter target spell.', cmc: 5, price: 0.1, identity: U }),
	cardOf('Counter Bear', {
		type: 'Creature — Bear',
		text: 'Counter target spell.',
		price: 0.1,
		identity: U
	}),
	cardOf('Divination', { type: 'Sorcery', text: 'Draw two cards.', price: 0.02, identity: U })
];

describe('alternatives', () => {
	const model = buildBudgetModel({ cards: counters });
	const drain = model.byOracleId.get('oracle-Mana Drain')!;
	const names = (c = ctx()) => alternatives(model, drain, c).map((a) => a.alt.card.name);

	it('cheaper cards of the same kind and function, within the identity and the format, best first', () => {
		// Cancel has Counterspell's very text: closer than Dissolve, despite the extra mana
		expect(names()).toEqual(['Counterspell', 'Cancel', 'Dissolve']);
	});

	it('leave out cards already in the deck and keep the limit', () => {
		expect(names(ctx({ inDeck: new Set(['oracle-Counterspell']) }))).toEqual([
			'Cancel',
			'Dissolve'
		]);
		expect(alternatives(model, drain, ctx(), 1)).toHaveLength(1);
	});

	it('explain themselves: same effect or same function, mana value', () => {
		const [counterspell, , dissolve] = alternatives(model, drain, ctx());
		expect(counterspell.reasons[0]).toMatchObject({ code: expect.stringMatching(/same-/) });
		expect(dissolve.reasons).toContainEqual({ code: 'cmc', delta: 1 });
	});

	it('nothing for a card without a price', () => {
		const free = buildBudgetModel({
			cards: [cardOf('Unpriced', { text: 'Counter target spell.', price: null }), ...counters]
		});
		expect(alternatives(free, free.byOracleId.get('oracle-Unpriced')!, ctx())).toEqual([]);
	});
});

describe('lands', () => {
	const lands = [
		cardOf('Watery Grave', {
			type: 'Land — Island Swamp',
			text: "As Watery Grave enters, you may pay 2 life. If you don't, it enters tapped.\n{T}: Add {U} or {B}.",
			cmc: 0,
			price: 7.5,
			produced: ['U', 'B']
		}),
		cardOf('Dismal Backwater', {
			type: 'Land',
			text: 'Dismal Backwater enters tapped.\nWhen Dismal Backwater enters, you gain 1 life.\n{T}: Add {U} or {B}.',
			cmc: 0,
			price: 0.05,
			produced: ['U', 'B']
		}),
		cardOf('Lonely Island', {
			type: 'Land',
			text: '{T}: Add {U}.',
			cmc: 0,
			price: 0.05,
			produced: ['U']
		}),
		cardOf('Island', {
			type: 'Basic Land — Island',
			text: '',
			cmc: 0,
			price: 0.01,
			produced: ['U']
		})
	];
	const model = buildBudgetModel({ cards: lands });

	it('produce the colours the land produces, never a basic land; say when they enter tapped', () => {
		const found = alternatives(model, model.byOracleId.get('oracle-Watery Grave')!, ctx());
		expect(found.map((a) => a.alt.card.name)).toEqual(['Dismal Backwater']);
		expect(found[0].reasons).toContainEqual({ code: 'same-colors' });
		expect(found[0].reasons).toContainEqual({ code: 'enters-tapped' });
	});
});
