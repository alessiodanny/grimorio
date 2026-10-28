import { describe, expect, it } from 'vitest';
import { checkLegality, validPair } from '../../../src/lib/deck/legality.ts';
import type { DeckEntry } from '../../../src/lib/deck/types.ts';
import { basic, card, entry, legalIn } from './helpers.ts';

/** `n` different filler cards of the given identity, one copy each. */
const fillers = (n: number, identity = '', board: DeckEntry['board'] = 'main') =>
	Array.from({ length: n }, (_, i) =>
		entry(board, 1, card(`Filler ${identity}${i}`, { identity }))
	);

const codes = (format: string | null, entries: DeckEntry[]) =>
	checkLegality(format, entries).problems.map((p) => p.code);

const legendary = (name: string, identity: string, over = {}) =>
	card(name, {
		types: ['creature'],
		supertypes: ['legendary'],
		identity,
		canBeCommander: true,
		...over
	});

describe('checkLegality: 60-card formats', () => {
	const bolt = card('Lightning Bolt', { types: ['instant'] });

	it('accepts a legal deck', () => {
		const deck = [entry('main', 4, bolt), ...fillers(56), ...fillers(15, '', 'side')];
		expect(checkLegality('modern', deck)).toEqual({ legal: true, rulesKnown: true, problems: [] });
	});

	it('checks no format at all when none is chosen', () => {
		expect(checkLegality(null, [entry('main', 9, bolt)])).toEqual({
			legal: true,
			rulesKnown: false,
			problems: []
		});
	});

	it('counts copies across main and sideboard, basic lands aside', () => {
		const deck = [
			entry('main', 4, bolt),
			entry('side', 1, bolt),
			entry('main', 30, basic('Mountain', 'R')),
			...fillers(26)
		];
		expect(checkLegality('modern', deck).problems).toEqual([
			{ code: 'too-many-copies', name: 'Lightning Bolt', count: 5, max: 4 }
		]);
	});

	it('lets "any number" and "up to seven" cards go past four', () => {
		const rats = card('Relentless Rats', { copyLimit: Infinity });
		const dwarves = card('Seven Dwarves', { copyLimit: 7 });
		expect(
			codes('legacy', [entry('main', 30, rats), entry('main', 7, dwarves), ...fillers(23)])
		).toEqual([]);
		expect(codes('legacy', [entry('main', 8, dwarves), ...fillers(52)])).toEqual([
			'too-many-copies'
		]);
	});

	it('reports banned and not legal cards', () => {
		const lotus = card('Black Lotus', { legalities: legalIn({ legacy: 'banned' }) });
		const token = card('Goblin', { legalities: legalIn({ legacy: 'not_legal' }) });
		const unknown = card('Mystery', { legalities: {} });
		expect(
			checkLegality('legacy', [
				entry('main', 1, lotus),
				entry('main', 1, token),
				entry('main', 1, unknown),
				...fillers(57)
			]).problems
		).toEqual([
			{ code: 'card-banned', name: 'Black Lotus' },
			{ code: 'card-not-legal', name: 'Goblin' },
			{ code: 'card-not-legal', name: 'Mystery' }
		]);
	});

	it('allows one copy of restricted cards in vintage', () => {
		const ring = card('Sol Ring', { legalities: legalIn({ vintage: 'restricted' }) });
		expect(codes('vintage', [entry('main', 1, ring), ...fillers(59)])).toEqual([]);
		expect(
			checkLegality('vintage', [entry('main', 1, ring), entry('side', 1, ring), ...fillers(59)])
				.problems
		).toEqual([{ code: 'restricted-copies', name: 'Sol Ring', count: 2, max: 1 }]);
	});

	it('checks the sizes of main deck and sideboard', () => {
		expect(checkLegality('standard', fillers(59)).problems).toEqual([
			{ code: 'main-size', count: 59, min: 60 }
		]);
		expect(checkLegality('pioneer', [...fillers(60), ...fillers(16, '', 'side')]).problems).toEqual(
			[{ code: 'side-size', count: 16, max: 15 }]
		);
	});

	it('ignores the maybeboard and reports cards no longer known', () => {
		const banned = card('Banned', { legalities: legalIn({ modern: 'banned' }) });
		expect(codes('modern', [...fillers(60), entry('maybe', 9, banned)])).toEqual([]);
		expect(
			checkLegality('modern', [...fillers(60), entry('main', 1, null, 'Gone Card')]).problems
		).toEqual([{ code: 'unknown-card', name: 'Gone Card' }]);
	});

	it('checks only the cards in formats with rules of their own', () => {
		const banned = card('Banned', { legalities: legalIn({ oathbreaker: 'banned' }) });
		expect(checkLegality('oathbreaker', [entry('main', 9, card('Many'))])).toEqual({
			legal: true,
			rulesKnown: false,
			problems: []
		});
		expect(checkLegality('oathbreaker', [entry('main', 1, banned)])).toMatchObject({
			legal: false,
			rulesKnown: false
		});
	});
});

describe('checkLegality: commander', () => {
	const atraxa = legendary('Atraxa', 'WUBG');

	it('accepts 99 cards plus the commander, within its identity', () => {
		expect(
			codes('commander', [entry('commander', 1, atraxa), ...fillers(60, 'G'), ...fillers(39, 'WU')])
		).toEqual([]);
	});

	it('is singleton except basic lands, with exactly 100 cards and no sideboard', () => {
		const forest = basic('Forest', 'G');
		const sol = card('Sol Ring');
		expect(
			codes('commander', [entry('commander', 1, atraxa), entry('main', 30, forest), ...fillers(69)])
		).toEqual([]);
		expect(
			checkLegality('commander', [
				entry('commander', 1, atraxa),
				entry('main', 2, sol),
				...fillers(97)
			]).problems
		).toEqual([{ code: 'too-many-copies', name: 'Sol Ring', count: 2, max: 1 }]);
		expect(codes('commander', [entry('commander', 1, atraxa), ...fillers(98)])).toEqual([
			'main-size'
		]);
		expect(
			codes('commander', [entry('commander', 1, atraxa), ...fillers(99), ...fillers(1, '', 'side')])
		).toEqual(['side-size']);
	});

	it('needs one or two eligible commanders', () => {
		expect(codes('commander', fillers(100))).toEqual(['commander-count']);
		const grizzly = card('Grizzly Bears', { identity: 'G' });
		expect(
			checkLegality('commander', [entry('commander', 1, grizzly), ...fillers(99)]).problems
		).toEqual([{ code: 'commander-not-eligible', names: ['Grizzly Bears'] }]);
		const teferi = card('Teferi, Temporal Archmage', {
			types: ['planeswalker'],
			supertypes: ['legendary'],
			canBeCommander: true
		});
		expect(codes('commander', [entry('commander', 1, teferi), ...fillers(99)])).toEqual([]);
	});

	it('takes two commanders only when they can pair', () => {
		const a = legendary('Thrasios', 'GU', { pairing: ['partner'] });
		const b = legendary('Tymna', 'WB', { pairing: ['partner'] });
		expect(
			codes('commander', [entry('commander', 1, a), entry('commander', 1, b), ...fillers(98, 'WU')])
		).toEqual([]);
		const plain = legendary('Krenko', 'R');
		expect(
			checkLegality('commander', [
				entry('commander', 1, a),
				entry('commander', 1, plain),
				...fillers(98)
			]).problems
		).toEqual([{ code: 'commander-pairing', names: ['Thrasios', 'Krenko'] }]);
		expect(codes('commander', [entry('commander', 3, a), ...fillers(97)])).toEqual([
			'too-many-copies',
			'commander-count'
		]);
	});

	it('knows the pairing kinds', () => {
		const pir = legendary('Pir, Imaginative Rascal', 'G', {
			pairing: ['partner-with'],
			partnerWith: 'Toothy, Imaginary Friend'
		});
		const toothy = legendary('Toothy, Imaginary Friend', 'U', {
			pairing: ['partner-with'],
			partnerWith: 'Pir, Imaginative Rascal'
		});
		const other = legendary('Other', 'U', { pairing: ['partner-with'], partnerWith: 'Someone' });
		expect(validPair(pir, toothy)).toBe(true);
		expect(validPair(pir, other)).toBe(false);
		const wilson = legendary('Wilson', 'G', { pairing: ['choose-background'] });
		const background = card('Raised by Giants', {
			types: ['enchantment'],
			supertypes: ['legendary'],
			subtypes: ['background'],
			identity: 'G'
		});
		expect(validPair(background, wilson)).toBe(true);
		expect(
			codes('commander', [
				entry('commander', 1, wilson),
				entry('commander', 1, background),
				...fillers(98, 'G')
			])
		).toEqual([]);
		expect(codes('commander', [entry('commander', 1, background), ...fillers(99, 'G')])).toEqual([
			'commander-not-eligible'
		]);
		const clara = legendary('Clara Oswald', 'W', { pairing: ['doctors-companion'] });
		const doctor = legendary('The Tenth Doctor', 'URG', { subtypes: ['time', 'lord', 'doctor'] });
		expect(validPair(clara, doctor)).toBe(true);
		const ff = (n: string) => legendary(n, 'W', { pairing: ['friends-forever'] });
		expect(validPair(ff('Will'), ff('Mike'))).toBe(true);
		expect(validPair(ff('Will'), legendary('X', 'W', { pairing: ['partner'] }))).toBe(false);
	});

	it('reports cards outside the colour identity of the commanders', () => {
		const red = card('Lightning Bolt', { identity: 'R' });
		expect(
			checkLegality('commander', [
				entry('commander', 1, atraxa),
				entry('main', 1, red),
				...fillers(98)
			]).problems
		).toEqual([{ code: 'outside-identity', name: 'Lightning Bolt' }]);
	});

	it('lets planeswalkers lead in Brawl and any creature in Pauper Commander', () => {
		const jace = card('Jace', {
			types: ['planeswalker'],
			supertypes: ['legendary'],
			identity: 'U'
		});
		expect(codes('brawl', [entry('commander', 1, jace), ...fillers(99, 'U')])).toEqual([]);
		expect(codes('commander', [entry('commander', 1, jace), ...fillers(99, 'U')])).toEqual([
			'commander-not-eligible'
		]);
		expect(codes('standardbrawl', [entry('commander', 1, jace), ...fillers(59, 'U')])).toEqual([]);
		const elf = card('Llanowar Elves', { identity: 'G' });
		expect(codes('paupercommander', [entry('commander', 1, elf), ...fillers(99, 'G')])).toEqual([]);
	});
});
