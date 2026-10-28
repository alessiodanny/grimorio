/**
 * Legality of a deck in a format (spec fase 4 §6.5). Problems are codes with data: the interface
 * turns them into translated messages. The maybeboard never counts.
 */
import { FORMAT_RULES, type FormatRules } from './formats.ts';
import type { DeckCardFacts, DeckEntry } from './types.ts';

export type LegalityProblem =
	| { code: 'card-not-legal' | 'card-banned'; name: string }
	| { code: 'restricted-copies' | 'too-many-copies'; name: string; count: number; max: number }
	| { code: 'main-size'; count: number; min?: number; exact?: number }
	| { code: 'side-size'; count: number; max: number }
	| {
			code: 'commander-count' | 'commander-not-eligible' | 'commander-pairing';
			names: string[];
	  }
	| { code: 'outside-identity'; name: string }
	| { code: 'unknown-card'; name: string };

export interface LegalityResult {
	legal: boolean;
	/** False when we do not know the deck-building rules of the format: only cards were checked. */
	rulesKnown: boolean;
	problems: LegalityProblem[];
}

const isBasicLand = (card: DeckCardFacts) =>
	card.supertypes.includes('basic') && card.types.includes('land');

function eligible(card: DeckCardFacts, kind: NonNullable<FormatRules['commander']>): boolean {
	if (kind === 'creature') return card.types.includes('creature') || card.canBeCommander;
	if (card.canBeCommander) return true;
	return (
		kind === 'legendary-or-planeswalker' &&
		card.supertypes.includes('legendary') &&
		card.types.includes('planeswalker')
	);
}

/** Whether two commanders can lead a deck together. */
export function validPair(a: DeckCardFacts, b: DeckCardFacts): boolean {
	if (a.oracleId === b.oracleId) return false;
	const has = (c: DeckCardFacts, p: DeckCardFacts['pairing'][number]) => c.pairing.includes(p);
	if (has(a, 'partner') && has(b, 'partner')) return true;
	if (has(a, 'partner-with') && a.partnerWith === b.name && b.partnerWith === a.name) return true;
	if (has(a, 'friends-forever') && has(b, 'friends-forever')) return true;
	const background = (x: DeckCardFacts, y: DeckCardFacts) =>
		has(x, 'choose-background') && y.subtypes.includes('background');
	if (background(a, b) || background(b, a)) return true;
	const doctor = (x: DeckCardFacts, y: DeckCardFacts) =>
		has(x, 'doctors-companion') && y.subtypes.includes('doctor');
	return doctor(a, b) || doctor(b, a);
}

export function checkLegality(format: string | null, entries: DeckEntry[]): LegalityResult {
	if (!format) return { legal: true, rulesKnown: false, problems: [] };
	const rules: FormatRules | undefined = FORMAT_RULES[format];
	const problems: LegalityProblem[] = [];
	const playing = entries.filter((e) => e.board !== 'maybe');

	// copies per card across main, sideboard and commander
	const copies = new Map<string, { card: DeckCardFacts; count: number }>();
	for (const { card, quantity, cardName } of playing) {
		if (!card) {
			problems.push({ code: 'unknown-card', name: cardName });
			continue;
		}
		const seen = copies.get(card.oracleId);
		if (seen) seen.count += quantity;
		else copies.set(card.oracleId, { card, count: quantity });
	}

	for (const { card, count } of copies.values()) {
		const status = card.legalities[format] ?? 'not_legal';
		if (status === 'banned') problems.push({ code: 'card-banned', name: card.name });
		else if (status === 'not_legal') problems.push({ code: 'card-not-legal', name: card.name });
		else if (status === 'restricted' && count > 1)
			problems.push({ code: 'restricted-copies', name: card.name, count, max: 1 });
		else if (rules && !isBasicLand(card)) {
			const max = card.copyLimit ?? rules.maxCopies;
			if (count > max) problems.push({ code: 'too-many-copies', name: card.name, count, max });
		}
	}

	if (!rules) return { legal: problems.length === 0, rulesKnown: false, problems };

	const sum = (board: DeckEntry['board']) =>
		playing.filter((e) => e.board === board).reduce((n, e) => n + e.quantity, 0);
	const main = sum('main') + sum('commander');
	if (rules.exactMain !== undefined) {
		if (main !== rules.exactMain)
			problems.push({ code: 'main-size', count: main, exact: rules.exactMain });
	} else if (main < rules.minMain)
		problems.push({ code: 'main-size', count: main, min: rules.minMain });
	const side = sum('side');
	if (side > rules.maxSide) problems.push({ code: 'side-size', count: side, max: rules.maxSide });

	if (rules.commander) {
		const commanders = playing
			.filter((e) => e.board === 'commander')
			.flatMap((e) => Array.from({ length: e.quantity }, () => e));
		const known = commanders.flatMap((e) => (e.card ? [e.card] : []));
		const names = commanders.map((e) => e.card?.name ?? e.cardName);
		if (commanders.length === 0 || commanders.length > 2)
			problems.push({ code: 'commander-count', names });
		else if (known.length === 2) {
			const [a, b] = known;
			if (!validPair(a, b)) problems.push({ code: 'commander-pairing', names });
			// a Background leads only next to "Choose a Background": validPair already said so
			const lone = known.filter(
				(c) => !eligible(c, rules.commander!) && !c.subtypes.includes('background')
			);
			if (lone.length)
				problems.push({ code: 'commander-not-eligible', names: lone.map((c) => c.name) });
		} else if (known.length === 1 && !eligible(known[0], rules.commander))
			problems.push({ code: 'commander-not-eligible', names: [known[0].name] });

		if (known.length > 0) {
			const identity = new Set(known.flatMap((c) => c.identity.split('')));
			for (const { card } of copies.values()) {
				if ([...card.identity].some((letter) => !identity.has(letter)))
					problems.push({ code: 'outside-identity', name: card.name });
			}
		}
	}

	return { legal: problems.length === 0, rulesKnown: true, problems };
}
