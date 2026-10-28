/**
 * The collection in the database (spec fase 4 §5.2, §7). Every query filters by the user: nobody reads
 * or changes someone else's rows, not even their counts.
 */
import { and, asc, count, eq, inArray, sql } from 'drizzle-orm';
import type { Condition, Finish } from '#lib/collection/types.ts';
import type { Db } from '../db/client.ts';
import { collectionItems, users, type CollectionItemRow } from '../db/schema.ts';
import { COLLECTION_LIMITS } from './limits.ts';
import type { ResolvedItem } from './resolve.ts';

export type { CollectionItemRow };

/** What makes a row: the same printing in another finish, language or condition is another row. */
export interface ItemKey {
	printingId: string;
	finish: Finish;
	lang: string;
	condition: Condition;
}

export interface ItemChange extends ItemKey {
	oracleId: string;
	cardName: string;
	quantity: number;
}

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

const keyOf = (userId: string, k: ItemKey) =>
	and(
		eq(collectionItems.userId, userId),
		eq(collectionItems.printingId, k.printingId),
		eq(collectionItems.finish, k.finish),
		eq(collectionItems.lang, k.lang),
		eq(collectionItems.condition, k.condition)
	);

/** One user's changes run one after the other (limits and sums stay right under parallel requests). */
const lockUser = (tx: Tx, userId: string) =>
	tx.execute(sql`SELECT 1 FROM ${users} WHERE ${users.id} = ${userId} FOR UPDATE`);

async function rowCount(tx: Tx, userId: string): Promise<number> {
	const [{ n }] = await tx
		.select({ n: count() })
		.from(collectionItems)
		.where(eq(collectionItems.userId, userId));
	return n;
}

/** Sets the copies of a row (0 removes it); with `add`, adds them. Returns the copies now in the row. */
export async function setItem(
	db: Db,
	userId: string,
	change: ItemChange,
	opts: { add?: boolean } = {}
): Promise<{ result: 'ok'; quantity: number } | { result: 'limit' }> {
	return db.transaction(async (tx) => {
		await lockUser(tx, userId);
		const where = keyOf(userId, change);
		const [existing] = await tx
			.select({ quantity: collectionItems.quantity })
			.from(collectionItems)
			.where(where);
		const quantity = opts.add ? (existing?.quantity ?? 0) + change.quantity : change.quantity;
		if (quantity > COLLECTION_LIMITS.copiesPerRow) return { result: 'limit' };
		if (quantity <= 0) {
			await tx.delete(collectionItems).where(where);
			return { result: 'ok', quantity: 0 };
		}
		if (existing) {
			await tx
				.update(collectionItems)
				.set({ quantity, updatedAt: sql`now()` })
				.where(where);
		} else {
			if ((await rowCount(tx, userId)) >= COLLECTION_LIMITS.rowsPerUser) return { result: 'limit' };
			await tx.insert(collectionItems).values({ ...change, quantity, userId });
		}
		return { result: 'ok', quantity };
	});
}

export function listItems(db: Db, userId: string): Promise<CollectionItemRow[]> {
	return db
		.select()
		.from(collectionItems)
		.where(eq(collectionItems.userId, userId))
		.orderBy(asc(collectionItems.cardName), asc(collectionItems.id));
}

export function itemsOfOracle(
	db: Db,
	userId: string,
	oracleId: string
): Promise<CollectionItemRow[]> {
	return db
		.select()
		.from(collectionItems)
		.where(and(eq(collectionItems.userId, userId), eq(collectionItems.oracleId, oracleId)))
		.orderBy(asc(collectionItems.id));
}

/** Copies per card (any printing, finish, language, condition); only of `oracleIds` when given. */
export async function ownedCounts(
	db: Db,
	userId: string,
	oracleIds?: readonly string[]
): Promise<Map<string, number>> {
	if (oracleIds && oracleIds.length === 0) return new Map();
	const rows = await db
		.select({
			oracleId: collectionItems.oracleId,
			copies: sql<number>`sum(${collectionItems.quantity})::int`
		})
		.from(collectionItems)
		.where(
			and(
				eq(collectionItems.userId, userId),
				oracleIds ? inArray(collectionItems.oracleId, [...oracleIds]) : undefined
			)
		)
		.groupBy(collectionItems.oracleId);
	return new Map(rows.map((r) => [r.oracleId, r.copies]));
}

const BATCH = 1000;

/**
 * Saves an import, all or nothing: `replace` empties the collection first, `add` sums with the rows
 * already there. Over the row limit nothing is saved.
 */
export async function importItems(
	db: Db,
	userId: string,
	items: ResolvedItem[],
	mode: 'add' | 'replace'
): Promise<'ok' | 'limit'> {
	const over = Symbol('over the limit');
	try {
		await db.transaction(async (tx) => {
			await lockUser(tx, userId);
			if (mode === 'replace')
				await tx.delete(collectionItems).where(eq(collectionItems.userId, userId));
			for (let i = 0; i < items.length; i += BATCH) {
				await tx
					.insert(collectionItems)
					.values(
						items.slice(i, i + BATCH).map((item) => ({
							userId,
							printingId: item.printingId,
							oracleId: item.oracleId,
							cardName: item.cardName,
							finish: item.finish,
							lang: item.lang,
							condition: item.condition,
							quantity: item.quantity
						}))
					)
					.onConflictDoUpdate({
						target: [
							collectionItems.userId,
							collectionItems.printingId,
							collectionItems.finish,
							collectionItems.lang,
							collectionItems.condition
						],
						set: {
							quantity: sql`least(${COLLECTION_LIMITS.copiesPerRow}, ${collectionItems.quantity} + excluded.quantity)`,
							updatedAt: sql`now()`
						}
					});
			}
			if ((await rowCount(tx, userId)) > COLLECTION_LIMITS.rowsPerUser) throw over;
		});
	} catch (err) {
		if (err === over) return 'limit';
		throw err;
	}
	return 'ok';
}

export async function clearCollection(db: Db, userId: string): Promise<number> {
	const rows = await db
		.delete(collectionItems)
		.where(eq(collectionItems.userId, userId))
		.returning({ id: collectionItems.id });
	return rows.length;
}
