/**
 * The budget version of a deck (spec fase 6): from the deck, the viewer's collection and the index
 * to the page, and the new deck saved with the chosen replacements (§8).
 */
import { applySwaps, newProblems, type BudgetEntry } from '#lib/budget/apply.ts';
import { proposal, type PlanRow } from '#lib/budget/plan.ts';
import {
	allowedInDeck,
	alternatives,
	buildBudgetModel,
	cheaper,
	cheapestCents,
	type AlternativeContext,
	type BudgetCard,
	type BudgetModel,
	type Reason
} from '#lib/budget/similar.ts';
import { FORMATS, FORMAT_RULES } from '#lib/deck/formats.ts';
import { checkLegality, type LegalityProblem } from '#lib/deck/legality.ts';
import { isBasicLand } from '#lib/deck/missing.ts';
import type { DeckCardFacts } from '#lib/deck/types.ts';
import { maskFromLetters } from '#lib/query/colors.ts';
import type { Db } from '../db/client.ts';
import { ownedCounts } from '../collection/repo.ts';
import { deckEntries } from '../deck/entries.ts';
import { factsOf } from '../deck/facts.ts';
import { deckSlug } from '../deck/ids.ts';
import { DECK_LIMITS } from '../deck/limits.ts';
import { createDeck, getDeckForViewer, type Deck, type DeckView } from '../deck/repo.ts';
import type { SearchIndex } from '../index/build.ts';

export const BUDGET_LIMITS = {
	maxBudget: 100_000,
	minReduce: 1,
	maxReduce: 90,
	defaultReduce: 50,
	/** Cards not proposed are listed from this price per copy (cents). */
	listFrom: 100
} as const;

export type Cap = { kind: 'budget'; cents: number } | { kind: 'reduce'; percent: number };

export interface BudgetParams {
	cap: Cap;
	/** A format chosen on the page; null: the deck's. */
	format: string | null;
}

/** The query of the page: `budget` in euro (comma or point), else `reduce` in percent, and `format`. */
export function readBudgetParams(query: URLSearchParams): BudgetParams {
	const format = query.get('format');
	const euro = Number((query.get('budget') ?? '').trim().replace(',', '.'));
	const percent = Number(query.get('reduce'));
	const cap: Cap =
		query.get('budget')?.trim() &&
		Number.isFinite(euro) &&
		euro >= 0 &&
		euro <= BUDGET_LIMITS.maxBudget
			? { kind: 'budget', cents: Math.round(euro * 100) }
			: Number.isInteger(percent) &&
				  percent >= BUDGET_LIMITS.minReduce &&
				  percent <= BUDGET_LIMITS.maxReduce
				? { kind: 'reduce', percent }
				: { kind: 'reduce', percent: BUDGET_LIMITS.defaultReduce };
	return { cap, format: format && FORMATS.includes(format) ? format : null };
}

const models = new WeakMap<SearchIndex, BudgetModel>();

/** Built at the first request for an index, then kept as long as the index lives (§10). */
export function budgetModel(index: SearchIndex): BudgetModel {
	let model = models.get(index);
	if (!model) models.set(index, (model = buildBudgetModel(index)));
	return model;
}

export interface BudgetAlternativeView {
	oracleId: string;
	price: number;
	score: number;
	reasons: Reason[];
	facts: DeckCardFacts;
}

export interface BudgetRowView {
	oracleId: string;
	facts: DeckCardFacts;
	price: number;
	toBuy: number;
	owned: number;
	alternatives: BudgetAlternativeView[];
	/** The alternative of the proposal (§6), or null. */
	proposed: string | null;
}

export interface BudgetView {
	deck: { id: string; name: string; slug: string; format: string | null };
	/** The format the alternatives are legal in; null: the page asks for one. */
	format: string | null;
	cap: Cap;
	capCents: number;
	/** Spending before, and with the proposal (§4, §6). */
	before: number;
	after: number;
	reached: boolean;
	/** Spending of the cards that are not in `rows`. */
	fixed: number;
	rows: BudgetRowView[];
	/** Copies to buy without a price. */
	noPrice: number;
	/** The viewer's collection counts (only the owner's). */
	owned: Record<string, number> | null;
	/** The deck, for the legality of the result in the browser. */
	entries: BudgetEntry[];
	problems: LegalityProblem[];
}

interface Prepared {
	view: DeckView;
	entries: BudgetEntry[];
	owned: Record<string, number> | null;
	format: string | null;
	/** Copies to buy per card. */
	toBuy: Map<string, number>;
	ctx: (copies: number) => AlternativeContext;
}

async function prepare(
	db: Db,
	index: SearchIndex,
	deckId: string,
	viewerId: string | null,
	chosenFormat: string | null
): Promise<Prepared | null> {
	const view = await getDeckForViewer(db, deckId, viewerId);
	if (!view) return null;
	const entries = deckEntries(index, view.cards);
	const playing = entries.filter((e) => e.board !== 'maybe');
	const owned =
		view.isOwner && viewerId
			? Object.fromEntries(
					await ownedCounts(db, viewerId, [...new Set(playing.map((e) => e.oracleId))])
				)
			: null;
	const needed = new Map<string, number>();
	for (const e of playing) needed.set(e.oracleId, (needed.get(e.oracleId) ?? 0) + e.quantity);
	const toBuy = new Map(
		[...needed].map(([id, n]) => [id, Math.max(0, n - (owned?.[id] ?? 0))] as const)
	);

	const format = chosenFormat ?? view.deck.format;
	const commanders = playing.filter((e) => e.board === 'commander' && e.card);
	const identityOf = (list: typeof playing) =>
		maskFromLetters(list.flatMap((e) => (e.card ? [...e.card.identity] : [])));
	const identity =
		format && FORMAT_RULES[format]?.commander && commanders.length
			? identityOf(commanders)
			: identityOf(playing);
	const inDeck = new Set(playing.map((e) => e.oracleId));
	return {
		view,
		entries,
		owned,
		format,
		toBuy,
		ctx: (copies) => ({ format: format ?? '', identity, inDeck, copies })
	};
}

/** Whether a deck row can be replaced at all (§2): not a commander, a basic land or an unknown card. */
const replaceable = (e: BudgetEntry) =>
	(e.board === 'main' || e.board === 'side') && e.card !== null && !isBasicLand(e.card);

export async function budgetView(
	db: Db,
	index: SearchIndex,
	deckId: string,
	viewerId: string | null,
	params: BudgetParams
): Promise<BudgetView | null> {
	const prep = await prepare(db, index, deckId, viewerId, params.format);
	if (!prep) return null;
	const { view, entries, owned, format, toBuy } = prep;
	const model = budgetModel(index);

	// spending per card (§4): basic lands never count
	const priced = new Map<string, number>();
	let before = 0;
	let noPrice = 0;
	for (const [oracleId, copies] of toBuy) {
		const card = index.byOracleId.get(oracleId);
		const facts = entries.find((e) => e.oracleId === oracleId)?.card;
		if (!card || !facts || isBasicLand(facts) || copies === 0) continue;
		const price = cheapestCents(card);
		if (price === null) noPrice += copies;
		else {
			priced.set(oracleId, price);
			before += price * copies;
		}
	}

	const candidates = format
		? [...new Set(entries.filter(replaceable).map((e) => e.oracleId))].flatMap((oracleId) => {
				const copies = toBuy.get(oracleId) ?? 0;
				const original = model.byOracleId.get(oracleId);
				if (!original || copies === 0 || !priced.has(oracleId)) return [];
				const found = alternatives(model, original, prep.ctx(copies));
				return found.length ? [{ original, copies, found }] : [];
			})
		: [];
	const planRows: PlanRow[] = candidates.map(({ original, copies, found }) => ({
		key: original.card.oracleId,
		toBuy: copies,
		price: original.price!,
		alternatives: found.map((a) => ({
			key: a.alt.card.oracleId,
			price: a.alt.price!,
			score: a.score
		}))
	}));
	const replaceableSpend = planRows.reduce((n, r) => n + r.price * r.toBuy, 0);
	const capCents =
		params.cap.kind === 'budget'
			? params.cap.cents
			: Math.round((before * (100 - params.cap.percent)) / 100);
	const plan = proposal(planRows, before - replaceableSpend, capCents);

	const rows: BudgetRowView[] = candidates
		.map(({ original, copies, found }) => ({
			oracleId: original.card.oracleId,
			facts: factsOf(original.card, null),
			price: original.price!,
			toBuy: copies,
			owned: owned?.[original.card.oracleId] ?? 0,
			alternatives: found.map((a) => ({
				oracleId: a.alt.card.oracleId,
				price: a.alt.price!,
				score: Math.round(a.score * 100) / 100,
				reasons: a.reasons,
				facts: factsOf(a.alt.card, null)
			})),
			proposed: plan.chosen.get(original.card.oracleId) ?? null
		}))
		.filter((r) => r.proposed !== null || r.price >= BUDGET_LIMITS.listFrom)
		.sort(
			(a, b) =>
				Number(b.proposed !== null) - Number(a.proposed !== null) ||
				b.price * b.toBuy - a.price * a.toBuy ||
				a.facts.name.localeCompare(b.facts.name)
		);
	const shown = rows.reduce((n, r) => n + r.price * r.toBuy, 0);

	return {
		deck: {
			id: view.deck.id,
			name: view.deck.name,
			slug: deckSlug(view.deck.name),
			format: view.deck.format
		},
		format,
		cap: params.cap,
		capCents,
		before,
		after: plan.after,
		reached: plan.reached,
		fixed: before - shown,
		rows,
		noPrice,
		owned,
		entries,
		problems: format ? checkLegality(format, entries).problems : []
	};
}

export type SaveOutcome =
	| { status: 'ok'; deck: Deck }
	| { status: 'not-found' }
	| { status: 'limit' }
	| { status: 'invalid' }
	| { status: 'illegal'; problems: LegalityProblem[] };

/**
 * The new deck (§8): every replacement must pass the filters of §5.1 and save money, and the result
 * must not have legality problems the deck did not have.
 */
export async function saveBudgetDeck(
	db: Db,
	index: SearchIndex,
	deckId: string,
	userId: string,
	format: string | null,
	swaps: ReadonlyMap<string, string>,
	/** The new deck's name, from the deck's. */
	nameOf: (deckName: string) => string
): Promise<SaveOutcome> {
	const prep = await prepare(db, index, deckId, userId, format);
	if (!prep) return { status: 'not-found' };
	if (!prep.format || swaps.size === 0) return { status: 'invalid' };
	const model = budgetModel(index);
	const facts = new Map<string, DeckCardFacts>();
	for (const [from, to] of swaps) {
		const row = prep.entries.find((e) => e.oracleId === from && replaceable(e));
		const original = model.byOracleId.get(from);
		const alt: BudgetCard | undefined = model.byOracleId.get(to);
		const copies = prep.toBuy.get(from) ?? 0;
		if (!row || !original || !alt || copies === 0) return { status: 'invalid' };
		if (!cheaper(original, alt) || !allowedInDeck(original, alt, prep.ctx(copies)))
			return { status: 'invalid' };
		facts.set(from, factsOf(alt.card, null));
	}
	const result = applySwaps(prep.entries, facts, prep.owned);
	const problems = newProblems(
		checkLegality(prep.format, prep.entries).problems,
		checkLegality(prep.format, result).problems
	);
	if (problems.length) return { status: 'illegal', problems };

	const { deck } = prep.view;
	const created = await createDeck(
		db,
		userId,
		{
			name: nameOf(deck.name).slice(0, DECK_LIMITS.nameLength),
			format: prep.format,
			description: deck.description,
			coverOracleId: deck.coverOracleId
		},
		result.map((e) => ({
			board: e.board,
			oracleId: e.oracleId,
			printingId: e.printingId,
			cardName: e.card?.name ?? e.cardName,
			quantity: e.quantity
		}))
	);
	return created === 'limit' ? { status: 'limit' } : { status: 'ok', deck: created };
}
