/**
 * Decks in the database (spec fase 4 §5.1, §6). Every function that reads a private deck or changes
 * anything takes the user id and filters by owner in the same query: a deck of someone else is "not
 * found", never "forbidden".
 */
import { and, asc, count, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { FORMATS } from '#lib/deck/formats.ts';
import { cleanTags, type DeckTag } from '#lib/deck/tags.ts';
import { BOARDS, type Board } from '#lib/deck/types.ts';
import type { Db } from '../db/client.ts';
import {
	deckCards,
	decks,
	users,
	type DeckCardRow,
	type DeckRow,
	type DeckVisibility
} from '../db/schema.ts';
import { newDeckId } from './ids.ts';
import { DECK_LIMITS } from './limits.ts';

export type Deck = DeckRow;
export type { DeckCardRow };

export interface DeckInput {
	name: string;
	format: string | null;
	description: string;
	visibility: DeckVisibility;
	coverOracleId: string | null;
	/** Fase 12: strategy tags, at most three. */
	tags: DeckTag[];
}

export interface NewDeckCard {
	board: Board;
	oracleId: string;
	printingId: string | null;
	cardName: string;
	quantity: number;
	/** Key card of the trial hand (main deck only); copies and imports carry it. */
	isKey?: boolean;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string =>
	typeof value === 'string' && UUID_RE.test(value);
export const isBoard = (value: unknown): value is Board => BOARDS.includes(value as Board);

/**
 * Checks and cleans a (partial) deck input; `null` for a field that is not valid. Unknown fields are
 * dropped. Returns the clean patch, or the name of the first invalid field.
 */
export function cleanDeckInput(
	raw: Record<string, unknown>
): { ok: true; value: Partial<DeckInput> } | { ok: false; field: keyof DeckInput } {
	const value: Partial<DeckInput> = {};
	if ('name' in raw) {
		const name = typeof raw.name === 'string' ? raw.name.normalize('NFC').trim() : '';
		if (name.length < 1 || name.length > DECK_LIMITS.nameLength)
			return { ok: false, field: 'name' };
		value.name = name;
	}
	if ('format' in raw) {
		if (raw.format === null || raw.format === '') value.format = null;
		else if (typeof raw.format === 'string' && FORMATS.includes(raw.format))
			value.format = raw.format;
		else return { ok: false, field: 'format' };
	}
	if ('description' in raw) {
		const text =
			typeof raw.description === 'string' ? raw.description.replace(/\r\n?/g, '\n') : null;
		if (text === null || text.length > DECK_LIMITS.descriptionLength)
			return { ok: false, field: 'description' };
		value.description = text.trim();
	}
	if ('visibility' in raw) {
		if (raw.visibility !== 'private' && raw.visibility !== 'public')
			return { ok: false, field: 'visibility' };
		value.visibility = raw.visibility;
	}
	if ('tags' in raw) {
		const tags = cleanTags(raw.tags);
		if (!tags) return { ok: false, field: 'tags' };
		value.tags = tags;
	}
	if ('coverOracleId' in raw) {
		if (raw.coverOracleId === null) value.coverOracleId = null;
		else if (isUuid(raw.coverOracleId)) value.coverOracleId = raw.coverOracleId;
		else return { ok: false, field: 'coverOracleId' };
	}
	return { ok: true, value };
}

export async function countDecks(db: Db, userId: string): Promise<number> {
	const [row] = await db.select({ n: count() }).from(decks).where(eq(decks.userId, userId));
	return row.n;
}

/** A new deck, or `limit` when the user already has the maximum. */
export async function createDeck(
	db: Db,
	userId: string,
	input: Partial<DeckInput> & { name: string },
	cards: NewDeckCard[] = []
): Promise<Deck | 'limit'> {
	if (cards.length > DECK_LIMITS.rowsPerDeck) return 'limit';
	return db.transaction(async (tx) => {
		// one creation at a time per user, so two parallel requests cannot pass the limit together
		await tx.execute(sql`SELECT 1 FROM ${users} WHERE ${users.id} = ${userId} FOR UPDATE`);
		const [{ n }] = await tx.select({ n: count() }).from(decks).where(eq(decks.userId, userId));
		if (n >= DECK_LIMITS.decksPerUser) return 'limit';
		const [deck] = await tx
			.insert(decks)
			.values({ ...input, id: newDeckId(), userId })
			.returning();
		const rows = mergeCards(cards);
		if (rows.length)
			await tx.insert(deckCards).values(rows.map((c) => ({ ...c, deckId: deck.id })));
		return deck;
	});
}

/** Rows with the same board and card become one (copies summed, capped). */
function mergeCards(cards: NewDeckCard[]): NewDeckCard[] {
	const merged = new Map<string, NewDeckCard>();
	for (const card of cards) {
		const key = `${card.board}\n${card.oracleId}`;
		const seen = merged.get(key);
		if (seen) {
			seen.quantity = Math.min(DECK_LIMITS.copiesPerRow, seen.quantity + card.quantity);
			seen.printingId ??= card.printingId;
			seen.isKey ||= card.isKey;
		} else merged.set(key, { ...card });
	}
	return [...merged.values()];
}

export interface DeckView {
	deck: Deck;
	cards: DeckCardRow[];
	owner: { displayName: string };
	isOwner: boolean;
}

/** A deck as `viewerId` may see it: their own, or anyone's public deck. */
export async function getDeckForViewer(
	db: Db,
	id: string,
	viewerId: string | null
): Promise<DeckView | null> {
	const visible = viewerId
		? or(eq(decks.visibility, 'public'), eq(decks.userId, viewerId))
		: eq(decks.visibility, 'public');
	const [row] = await db
		.select({ deck: decks, displayName: users.displayName })
		.from(decks)
		.innerJoin(users, eq(users.id, decks.userId))
		.where(and(eq(decks.id, id), visible));
	if (!row) return null;
	const cards = await db
		.select()
		.from(deckCards)
		.where(eq(deckCards.deckId, id))
		.orderBy(asc(deckCards.cardName));
	return {
		deck: row.deck,
		cards,
		owner: { displayName: row.displayName },
		isOwner: row.deck.userId === viewerId
	};
}

/** The user's decks, last changed first, with their cards (for counts, legality and price). */
export async function listDecks(
	db: Db,
	userId: string
): Promise<Array<{ deck: Deck; cards: DeckCardRow[] }>> {
	const rows = await db
		.select()
		.from(decks)
		.where(eq(decks.userId, userId))
		.orderBy(desc(decks.updatedAt));
	if (!rows.length) return [];
	const cards = await db
		.select()
		.from(deckCards)
		.where(
			inArray(
				deckCards.deckId,
				rows.map((d) => d.id)
			)
		);
	return rows.map((deck) => ({ deck, cards: cards.filter((c) => c.deckId === deck.id) }));
}

/**
 * Public decks for the community page (spec fase 12 §4), last changed first, with their cards and
 * the author's display name. Format and tag filter in SQL; the rest needs the index.
 */
export async function publicDecksWithCards(
	db: Db,
	filters: { format: string | null; tag: DeckTag | null },
	limit: number
): Promise<Array<{ deck: Deck; author: string; cards: DeckCardRow[] }>> {
	const rows = await db
		.select({ deck: decks, author: users.displayName })
		.from(decks)
		.innerJoin(users, eq(users.id, decks.userId))
		.where(
			and(
				eq(decks.visibility, 'public'),
				filters.format ? eq(decks.format, filters.format) : undefined,
				filters.tag ? sql`${filters.tag} = ANY(${decks.tags})` : undefined
			)
		)
		.orderBy(desc(decks.updatedAt), asc(decks.id))
		.limit(limit);
	if (!rows.length) return [];
	const cards = await db
		.select()
		.from(deckCards)
		.where(
			inArray(
				deckCards.deckId,
				rows.map((r) => r.deck.id)
			)
		);
	return rows.map(({ deck, author }) => ({
		deck,
		author,
		cards: cards.filter((c) => c.deckId === deck.id)
	}));
}

/** The decks changed last, for the "Add to a deck" menu. */
export async function recentDecks(
	db: Db,
	userId: string,
	limit = 10
): Promise<Array<{ id: string; name: string }>> {
	return db
		.select({ id: decks.id, name: decks.name })
		.from(decks)
		.where(eq(decks.userId, userId))
		.orderBy(desc(decks.updatedAt))
		.limit(limit);
}

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/** Locks the deck if it belongs to the user (the changes of one deck run one after the other). */
async function lockOwned(tx: Tx, userId: string, id: string): Promise<boolean> {
	const rows = await tx
		.select({ id: decks.id })
		.from(decks)
		.where(and(eq(decks.id, id), eq(decks.userId, userId)))
		.for('update');
	return rows.length === 1;
}

const touch = (tx: Tx, id: string) =>
	tx
		.update(decks)
		.set({ updatedAt: sql`now()` })
		.where(eq(decks.id, id));

export async function updateDeck(
	db: Db,
	userId: string,
	id: string,
	patch: Partial<DeckInput>
): Promise<Deck | null> {
	const [deck] = await db
		.update(decks)
		.set({ ...patch, updatedAt: sql`now()` })
		.where(and(eq(decks.id, id), eq(decks.userId, userId)))
		.returning();
	return deck ?? null;
}

export async function deleteDeck(db: Db, userId: string, id: string): Promise<boolean> {
	const rows = await db
		.delete(decks)
		.where(and(eq(decks.id, id), eq(decks.userId, userId)))
		.returning({ id: decks.id });
	return rows.length === 1;
}

export type CardChange = NewDeckCard;

/**
 * Sets the copies of a card in a board (0 removes it); with `add`, adds them to those already there
 * ("Add to a deck"). Returns the copies now in the board.
 */
export async function setCard(
	db: Db,
	userId: string,
	id: string,
	change: CardChange,
	opts: { add?: boolean } = {}
): Promise<{ result: 'ok'; quantity: number; isKey: boolean } | { result: 'not-found' | 'limit' }> {
	return db.transaction(async (tx) => {
		if (!(await lockOwned(tx, userId, id))) return { result: 'not-found' };
		const where = and(
			eq(deckCards.deckId, id),
			eq(deckCards.board, change.board),
			eq(deckCards.oracleId, change.oracleId)
		);
		const [existing] = await tx
			.select({ q: deckCards.quantity, printingId: deckCards.printingId, isKey: deckCards.isKey })
			.from(deckCards)
			.where(where);
		const quantity = opts.add ? (existing?.q ?? 0) + change.quantity : change.quantity;
		if (quantity > DECK_LIMITS.copiesPerRow) return { result: 'limit' };
		if (quantity <= 0) {
			await tx.delete(deckCards).where(where);
		} else {
			if (!existing) {
				const [{ n }] = await tx
					.select({ n: count() })
					.from(deckCards)
					.where(eq(deckCards.deckId, id));
				if (n >= DECK_LIMITS.rowsPerDeck) return { result: 'limit' };
				await tx.insert(deckCards).values({ ...change, quantity, deckId: id });
			} else {
				await tx
					.update(deckCards)
					.set({
						quantity,
						// adding copies without a printing keeps the one already chosen
						printingId: opts.add ? (change.printingId ?? existing.printingId) : change.printingId
					})
					.where(where);
			}
		}
		await touch(tx, id);
		return {
			result: 'ok',
			quantity: Math.max(0, quantity),
			isKey: quantity > 0 && (existing?.isKey ?? false)
		};
	});
}

/**
 * Puts or takes the star of a key card (fase 10 §6.3): only on the main deck, at most
 * `DECK_LIMITS.keyCards` per deck.
 */
export async function setKey(
	db: Db,
	userId: string,
	id: string,
	oracleId: string,
	key: boolean
): Promise<'ok' | 'not-found' | 'limit'> {
	return db.transaction(async (tx) => {
		if (!(await lockOwned(tx, userId, id))) return 'not-found';
		const where = and(
			eq(deckCards.deckId, id),
			eq(deckCards.board, 'main'),
			eq(deckCards.oracleId, oracleId)
		);
		const [row] = await tx.select({ isKey: deckCards.isKey }).from(deckCards).where(where);
		if (!row) return 'not-found';
		if (row.isKey === key) return 'ok';
		if (key) {
			const [{ n }] = await tx
				.select({ n: count() })
				.from(deckCards)
				.where(and(eq(deckCards.deckId, id), eq(deckCards.isKey, true)));
			if (n >= DECK_LIMITS.keyCards) return 'limit';
		}
		await tx.update(deckCards).set({ isKey: key }).where(where);
		await touch(tx, id);
		return 'ok';
	});
}

/** Moves a card to another board, summing with the copies already there. */
export async function moveCard(
	db: Db,
	userId: string,
	id: string,
	move: { oracleId: string; from: Board; to: Board }
): Promise<'ok' | 'not-found' | 'limit'> {
	if (move.from === move.to) return 'ok';
	return db.transaction(async (tx) => {
		if (!(await lockOwned(tx, userId, id))) return 'not-found';
		const row = (board: Board) =>
			and(
				eq(deckCards.deckId, id),
				eq(deckCards.board, board),
				eq(deckCards.oracleId, move.oracleId)
			);
		const [from] = await tx.select().from(deckCards).where(row(move.from));
		if (!from) return 'not-found';
		const [to] = await tx.select().from(deckCards).where(row(move.to));
		if (to) {
			const quantity = to.quantity + from.quantity;
			if (quantity > DECK_LIMITS.copiesPerRow) return 'limit';
			await tx
				.update(deckCards)
				.set({ quantity, printingId: to.printingId ?? from.printingId })
				.where(row(move.to));
			// the star stays only where it was: on the main deck
			await tx.delete(deckCards).where(row(move.from));
		} else {
			// a card that leaves the main deck is no longer a key card
			await tx
				.update(deckCards)
				.set({ board: move.to, isKey: move.to === 'main' && from.isKey })
				.where(row(move.from));
		}
		await touch(tx, id);
		return 'ok';
	});
}

/** Replaces all the cards of a deck (import into an existing deck). */
export async function replaceCards(
	db: Db,
	userId: string,
	id: string,
	cards: NewDeckCard[]
): Promise<'ok' | 'not-found' | 'limit'> {
	const rows = mergeCards(cards);
	if (rows.length > DECK_LIMITS.rowsPerDeck) return 'limit';
	return db.transaction(async (tx) => {
		if (!(await lockOwned(tx, userId, id))) return 'not-found';
		// the stars of the cards that stay in the main deck survive the import
		const starred = new Set(
			(
				await tx
					.select({ oracleId: deckCards.oracleId })
					.from(deckCards)
					.where(and(eq(deckCards.deckId, id), eq(deckCards.isKey, true)))
			).map((r) => r.oracleId)
		);
		await tx.delete(deckCards).where(eq(deckCards.deckId, id));
		if (rows.length)
			await tx.insert(deckCards).values(
				rows.map((c) => ({
					...c,
					isKey: c.board === 'main' && starred.has(c.oracleId),
					deckId: id
				}))
			);
		await touch(tx, id);
		return 'ok';
	});
}

/**
 * Adds scanned cards to the main deck (fase 10 parte H §3), all or nothing: copies of the same card sum
 * and keep the first printing; a card already in the main deck keeps its printing. Over the copies
 * per row or the rows per deck nothing is saved.
 */
export async function addToMain(
	db: Db,
	userId: string,
	id: string,
	cards: { oracleId: string; printingId: string | null; cardName: string; quantity: number }[]
): Promise<'ok' | 'not-found' | 'limit'> {
	const merged = new Map<string, (typeof cards)[number]>();
	for (const c of cards) {
		const seen = merged.get(c.oracleId);
		if (seen) seen.quantity += c.quantity;
		else merged.set(c.oracleId, { ...c });
	}
	const over = Symbol('over the limit');
	try {
		return await db.transaction(async (tx) => {
			if (!(await lockOwned(tx, userId, id))) return 'not-found';
			const existing = new Map(
				(
					await tx
						.select({ oracleId: deckCards.oracleId, q: deckCards.quantity })
						.from(deckCards)
						.where(and(eq(deckCards.deckId, id), eq(deckCards.board, 'main')))
				).map((r) => [r.oracleId, r.q])
			);
			for (const c of merged.values()) {
				const before = existing.get(c.oracleId);
				if ((before ?? 0) + c.quantity > DECK_LIMITS.copiesPerRow) throw over;
				if (before === undefined)
					await tx.insert(deckCards).values({ ...c, board: 'main', deckId: id });
				else
					await tx
						.update(deckCards)
						.set({ quantity: before + c.quantity })
						.where(
							and(
								eq(deckCards.deckId, id),
								eq(deckCards.board, 'main'),
								eq(deckCards.oracleId, c.oracleId)
							)
						);
			}
			const [{ n }] = await tx
				.select({ n: count() })
				.from(deckCards)
				.where(eq(deckCards.deckId, id));
			if (n > DECK_LIMITS.rowsPerDeck) throw over;
			await touch(tx, id);
			return 'ok';
		});
	} catch (err) {
		if (err === over) return 'limit';
		throw err;
	}
}

/** Copies a deck the user can see (theirs, or a public one) into a new private deck of theirs. */
export async function copyDeck(
	db: Db,
	userId: string,
	sourceId: string,
	name: string
): Promise<Deck | 'limit' | null> {
	const source = await getDeckForViewer(db, sourceId, userId);
	if (!source) return null;
	const { deck } = source;
	return createDeck(
		db,
		userId,
		{
			name: name.slice(0, DECK_LIMITS.nameLength),
			format: deck.format,
			description: deck.description,
			coverOracleId: deck.coverOracleId,
			tags: deck.tags
		},
		source.cards.map((c) => ({
			board: c.board,
			oracleId: c.oracleId,
			printingId: c.printingId,
			cardName: c.cardName,
			quantity: c.quantity,
			isKey: c.isKey
		}))
	);
}

/** Public decks for the sitemap, last changed first. */
export async function publicDecks(
	db: Db,
	limit: number
): Promise<Array<{ id: string; name: string; updatedAt: Date }>> {
	return db
		.select({ id: decks.id, name: decks.name, updatedAt: decks.updatedAt })
		.from(decks)
		.where(eq(decks.visibility, 'public'))
		.orderBy(desc(decks.updatedAt))
		.limit(limit);
}
