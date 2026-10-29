/**
 * Cheaper alternatives of a card (spec fase 6 §5): hard filters, a score between 0 and 1 and short
 * reasons. The model holds what the comparison needs for every card of the index; it is built once
 * per index (`buildBudgetModel`) and only read afterwards.
 */
import { maskFromLetters } from '../query/colors.ts';
import type { IndexedCard } from '../query/types.ts';
import { parseTypeLine } from '../server/deck/facts.ts';
import type { CardType } from '../deck/types.ts';
import { rolesOf, type Role } from './roles.ts';
import { buildVectors, cosine, tokenize, type TextVector } from './text.ts';

export interface BudgetCard {
	card: IndexedCard;
	types: CardType[];
	land: boolean;
	basicLand: boolean;
	roles: Role[];
	vector: TextVector;
	/** Cardmarket low of the cheapest paper printing, in euro cents, or null. */
	price: number | null;
	/** Colours of mana the card produces, as a WUBRG mask. */
	produces: number;
	entersTapped: boolean;
	/** 0–1, from the EDHREC rank. */
	popularity: number;
}

export interface BudgetModel {
	cards: BudgetCard[];
	byOracleId: Map<string, BudgetCard>;
}

export type Reason =
	| { code: 'same-effect' }
	| { code: 'same-role'; roles: Role[] }
	| { code: 'cmc'; delta: number }
	| { code: 'speed'; to: 'instant' | 'sorcery' }
	| { code: 'body'; from: string; to: string }
	| { code: 'enters-tapped' }
	| { code: 'same-colors' };

export interface Alternative {
	alt: BudgetCard;
	score: number;
	reasons: Reason[];
}

export interface AlternativeContext {
	format: string;
	/** WUBRG mask of the deck's colour identity. */
	identity: number;
	/** Cards already in the deck (main, commander, sideboard). */
	inDeck: Set<string>;
	/** Copies the alternative would take. */
	copies: number;
}

export const SIMILARITY = {
	minScore: 0.3,
	maxCmcDelta: 2,
	/** An alternative costs at most this share of the card… */
	maxPriceShare: 0.5,
	/** …and saves at least this much per copy (cents). */
	minSaving: 25,
	sameEffect: 0.8,
	weights: { text: 0.45, roles: 0.3, types: 0.1, popularity: 0.15, cmc: 0.05 }
} as const;

const POPULARITY_SCALE = Math.log10(50_000);
const ENTERS_TAPPED = /\benters (?:the battlefield )?tapped\b/;
/** Shock lands and check lands enter tapped only if you choose so, or without the right lands. */
const TAPPED_UNLESS =
	/\benters (?:the battlefield )?tapped unless\b|\bif you don't, it enters (?:the battlefield )?tapped\b/;

/** Cardmarket low of the cheapest paper printing, in cents (§4): the deck's own price. */
export function cheapestCents(card: IndexedCard): number | null {
	const cms = card.printings.filter((p) => !p.digital && p.cm !== null).map((p) => p.cm!);
	return cms.length ? Math.round(Math.min(...cms) * 100) : null;
}

export function buildBudgetModel(index: { cards: IndexedCard[] }): BudgetModel {
	const playable = index.cards.filter((c) => !c.isExtra && c.printings.some((p) => !p.digital));
	const vectors = buildVectors(
		playable.map((c) => tokenize(c.textNorm, [c.nameNorm, ...c.faces.map((f) => f.nameNorm)]))
	);
	const cards = playable.map((card, i): BudgetCard => {
		const front = parseTypeLine(card.faces[0].typeLine);
		return {
			card,
			types: front.types,
			land: front.types.includes('land'),
			basicLand: front.types.includes('land') && front.supertypes.includes('basic'),
			roles: rolesOf(card.textNorm),
			vector: vectors[i],
			price: cheapestCents(card),
			produces: maskFromLetters(card.producedMana),
			entersTapped: ENTERS_TAPPED.test(card.textNorm) && !TAPPED_UNLESS.test(card.textNorm),
			popularity:
				card.edhrecRank === null
					? 0
					: Math.max(
							0,
							Math.min(1, 1 - Math.log10(Math.max(1, card.edhrecRank)) / POPULARITY_SCALE)
						)
		};
	});
	return { cards, byOracleId: new Map(cards.map((c) => [c.card.oracleId, c])) };
}

const isSpell = (types: CardType[]) => types.includes('instant') || types.includes('sorcery');

/** Same kind of card (§5.1): land with land, creature with creature, spells together, else a shared type. */
function sameKind(a: CardType[], b: CardType[]): boolean {
	if (a.includes('land') !== b.includes('land')) return false;
	if (a.includes('creature') !== b.includes('creature')) return false;
	if (isSpell(a) && isSpell(b)) return true;
	return a.some((t) => b.includes(t));
}

/** Whether `alt` may replace `original` in the deck (§5.1), price and similarity aside. */
export function allowedInDeck(
	original: BudgetCard,
	alt: BudgetCard,
	ctx: AlternativeContext
): boolean {
	if (alt === original || alt.basicLand || ctx.inDeck.has(alt.card.oracleId)) return false;
	const status = alt.card.legalities[ctx.format];
	if (status !== 'legal' && !(status === 'restricted' && ctx.copies === 1)) return false;
	if ((alt.card.identityMask & ~ctx.identity) !== 0) return false;
	if (!sameKind(original.types, alt.types)) return false;
	if (original.land) {
		const needed = original.produces & ctx.identity;
		if ((alt.produces & needed) !== needed) return false;
	} else if (Math.abs(alt.card.cmc - original.card.cmc) > SIMILARITY.maxCmcDelta) return false;
	return true;
}

/** Whether `alt` is cheap enough to be worth it (§5.1). */
export function cheaper(original: BudgetCard, alt: BudgetCard): boolean {
	if (original.price === null || alt.price === null) return false;
	return (
		alt.price <= original.price * SIMILARITY.maxPriceShare &&
		original.price - alt.price >= SIMILARITY.minSaving
	);
}

function sharedRoles(a: Role[], b: Role[]): Role[] {
	return a.filter((r) => b.includes(r));
}

/** The score without the text (§5.2): cheap, so the cosine is computed only when it can matter. */
function baseScore(original: BudgetCard, alt: BudgetCard): number {
	const w = SIMILARITY.weights;
	const shared = sharedRoles(original.roles, alt.roles);
	const union = new Set([...original.roles, ...alt.roles]).size;
	const roles = union === 0 ? 1 : shared.length / union;
	const sameTypes =
		original.types.length === alt.types.length &&
		original.types.every((t) => alt.types.includes(t));
	return (
		w.roles * roles +
		w.types * (sameTypes ? 1 : 0.5) +
		w.popularity * alt.popularity -
		w.cmc * (original.land ? 0 : Math.abs(alt.card.cmc - original.card.cmc))
	);
}

/** Score (§5.2) and reasons (§5.4) of an alternative that passed the filters. */
export function compare(original: BudgetCard, alt: BudgetCard): Alternative {
	const text = cosine(original.vector, alt.vector);
	const score = SIMILARITY.weights.text * text + baseScore(original, alt);
	const shared = sharedRoles(original.roles, alt.roles);
	const delta = alt.card.cmc - original.card.cmc;

	const reasons: Reason[] = [];
	if (text >= SIMILARITY.sameEffect) reasons.push({ code: 'same-effect' });
	else if (shared.length) reasons.push({ code: 'same-role', roles: shared.slice(0, 2) });
	if (!original.land) reasons.push({ code: 'cmc', delta });
	const instant = (t: CardType[]) => t.includes('instant');
	if (
		isSpell(original.types) &&
		isSpell(alt.types) &&
		instant(original.types) !== instant(alt.types)
	)
		reasons.push({ code: 'speed', to: instant(alt.types) ? 'instant' : 'sorcery' });
	const body = (c: IndexedCard) => `${c.powerRaw}/${c.toughnessRaw}`;
	if (
		original.types.includes('creature') &&
		original.card.powerRaw !== null &&
		alt.card.powerRaw !== null &&
		body(original.card) !== body(alt.card)
	)
		reasons.push({ code: 'body', from: body(original.card), to: body(alt.card) });
	if (original.land && original.produces) reasons.push({ code: 'same-colors' });
	if (original.land && alt.entersTapped && !original.entersTapped)
		reasons.push({ code: 'enters-tapped' });
	return { alt, score: Math.max(0, Math.min(1, score)), reasons: reasons.slice(0, 3) };
}

/** The best `limit` alternatives of a card, best first (ties: by name). */
export function alternatives(
	model: BudgetModel,
	original: BudgetCard,
	ctx: AlternativeContext,
	limit = 3
): Alternative[] {
	if (original.price === null) return [];
	const found: Alternative[] = [];
	const byScore = (a: Alternative, b: Alternative) =>
		b.score - a.score || a.alt.card.name.localeCompare(b.alt.card.name);
	for (const alt of model.cards) {
		if (!cheaper(original, alt) || !allowedInDeck(original, alt, ctx)) continue;
		if (original.roles.length && !sharedRoles(original.roles, alt.roles).length) continue;
		// even with the very same text it would not make the list
		const bar = found.length >= limit ? found[limit - 1].score : SIMILARITY.minScore;
		if (baseScore(original, alt) + SIMILARITY.weights.text < bar) continue;
		const result = compare(original, alt);
		if (result.score < SIMILARITY.minScore) continue;
		found.push(result);
		found.sort(byScore);
		if (found.length > limit) found.pop();
	}
	return found.slice(0, limit);
}
