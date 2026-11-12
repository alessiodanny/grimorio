/**
 * Users and their linked providers (spec fase 4 §4.2, §4.4). Without email there is no automatic
 * merge: a second provider is linked by hand, while signed in.
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import {
	accounts,
	collectionItems,
	wishlistItems,
	savedSearches,
	notifications,
	pushSubscriptions,
	deckCards,
	decks,
	feedback,
	printings,
	users
} from '../db/schema.ts';
import type { ProviderId, ProviderIdentity } from './providers.ts';
import type { SessionUser } from './session.ts';

export type SignInResult =
	| { kind: 'signed-in' | 'created' | 'linked'; userId: string }
	/** The provider account belongs to another user. */
	| { kind: 'taken' }
	/** The signed-in user already has another account of this provider. */
	| { kind: 'provider-linked' };

/**
 * Signs in with a provider identity. With `current` (a session is open) the identity is linked to that
 * user instead; `fallbackName` names a new user whose provider gave no name.
 */
export async function signIn(
	db: Db,
	provider: ProviderId,
	identity: ProviderIdentity,
	current: SessionUser | null,
	fallbackName: string
): Promise<SignInResult> {
	return db.transaction(async (tx) => {
		const [existing] = await tx
			.select({ userId: accounts.userId })
			.from(accounts)
			.where(and(eq(accounts.provider, provider), eq(accounts.providerUserId, identity.id)));
		if (existing) {
			if (current && current.id !== existing.userId) return { kind: 'taken' };
			return { kind: 'signed-in', userId: existing.userId };
		}
		if (current) {
			const [other] = await tx
				.select({ provider: accounts.provider })
				.from(accounts)
				.where(and(eq(accounts.userId, current.id), eq(accounts.provider, provider)));
			if (other) return { kind: 'provider-linked' };
			await tx
				.insert(accounts)
				.values({ provider, providerUserId: identity.id, userId: current.id });
			return { kind: 'linked', userId: current.id };
		}
		const [user] = await tx
			.insert(users)
			.values({ displayName: identity.name || fallbackName })
			.returning({ id: users.id });
		await tx.insert(accounts).values({ provider, providerUserId: identity.id, userId: user.id });
		return { kind: 'created', userId: user.id };
	});
}

export const DISPLAY_NAME_MIN = 2;
export const DISPLAY_NAME_MAX = 40;

/** The name as it would be saved, or null when outside 2–40 characters (§4.4). */
export function cleanDisplayName(raw: unknown): string | null {
	if (typeof raw !== 'string') return null;
	const name = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
	return name.length >= DISPLAY_NAME_MIN && name.length <= DISPLAY_NAME_MAX ? name : null;
}

export async function renameUser(db: Db, userId: string, raw: unknown): Promise<'ok' | 'invalid'> {
	const displayName = cleanDisplayName(raw);
	if (!displayName) return 'invalid';
	await db.update(users).set({ displayName, updatedAt: new Date() }).where(eq(users.id, userId));
	return 'ok';
}

export async function linkedProviders(
	db: Db,
	userId: string
): Promise<Array<{ provider: ProviderId; linkedAt: Date }>> {
	const rows = await db
		.select({ provider: accounts.provider, linkedAt: accounts.createdAt })
		.from(accounts)
		.where(eq(accounts.userId, userId))
		.orderBy(accounts.createdAt);
	return rows.map((r) => ({ provider: r.provider as ProviderId, linkedAt: r.linkedAt }));
}

/** Unlinks a provider, unless it is the last one: the account would be unreachable. */
export async function unlinkProvider(
	db: Db,
	userId: string,
	provider: string
): Promise<'ok' | 'last' | 'not-linked'> {
	return db.transaction(async (tx) => {
		const rows = await tx
			.select({ provider: accounts.provider })
			.from(accounts)
			.where(eq(accounts.userId, userId))
			.for('update');
		if (!rows.some((r) => r.provider === provider)) return 'not-linked';
		if (rows.length <= 1) return 'last';
		await tx
			.delete(accounts)
			.where(and(eq(accounts.userId, userId), eq(accounts.provider, provider)));
		return 'ok';
	});
}

/** Everything Tapped keeps about a user (§8), as downloaded from the account page. No session hashes. */
export interface UserExport {
	version: 1;
	exportedAt: string;
	account: {
		displayName: string;
		createdAt: string;
		providers: Array<{ provider: string; providerUserId: string; linkedAt: string }>;
	};
	decks: Array<{
		id: string;
		name: string;
		format: string | null;
		description: string;
		visibility: string;
		/** Phase 12. */
		tags: string[];
		createdAt: string;
		updatedAt: string;
		cards: Array<{
			board: string;
			cardName: string;
			oracleId: string;
			printingId: string | null;
			quantity: number;
			addedAt: string;
		}>;
	}>;
	/** Phase 4, tappa B. `printingId` is the Scryfall ID of the printing; set and number while it exists. */
	collection: Array<{
		cardName: string;
		printingId: string;
		set: string | null;
		collectorNumber: string | null;
		finish: string;
		lang: string;
		condition: string;
		quantity: number;
		addedAt: string;
		updatedAt: string;
	}>;
	/** Fase 10 §8: the wishlist, with its thresholds (cents, percent). */
	wishlist: Array<{
		cardName: string;
		printingId: string | null;
		set: string | null;
		collectorNumber: string | null;
		foil: boolean;
		belowCents: number | null;
		dropPercent: number | null;
		addedAt: string;
	}>;
	/** Fase 10 §7: the alerts, and how many devices receive push (never their addresses). */
	notifications: Array<{
		kind: string;
		payload: unknown;
		createdAt: string;
		readAt: string | null;
	}>;
	pushDevices: number;
	/** Fase 10 §9: the saved searches. */
	savedSearches: Array<{ name: string; query: string; alert: boolean; createdAt: string }>;
	/** Phase 8: the suggestions and reports sent while signed in. */
	feedback: Array<{
		createdAt: string;
		kind: string;
		message: string;
		contact: string | null;
		page: string | null;
		status: string;
	}>;
}

export async function exportUser(
	db: Db,
	userId: string,
	now: Date = new Date()
): Promise<UserExport> {
	const [user] = await db.select().from(users).where(eq(users.id, userId));
	if (!user) throw new Error('exportUser: unknown user');
	const providerRows = await db
		.select()
		.from(accounts)
		.where(eq(accounts.userId, userId))
		.orderBy(accounts.createdAt);
	const deckRows = await db
		.select()
		.from(decks)
		.where(eq(decks.userId, userId))
		.orderBy(decks.createdAt);
	const cardRows = deckRows.length
		? await db
				.select()
				.from(deckCards)
				.where(
					inArray(
						deckCards.deckId,
						deckRows.map((d) => d.id)
					)
				)
				.orderBy(deckCards.deckId, deckCards.board, deckCards.cardName)
		: [];
	const itemRows = await db
		.select({
			cardName: collectionItems.cardName,
			printingId: collectionItems.printingId,
			set: printings.setCode,
			cn: printings.collectorNumber,
			finish: collectionItems.finish,
			lang: collectionItems.lang,
			condition: collectionItems.condition,
			quantity: collectionItems.quantity,
			addedAt: collectionItems.addedAt,
			updatedAt: collectionItems.updatedAt
		})
		.from(collectionItems)
		.leftJoin(printings, eq(printings.id, collectionItems.printingId))
		.where(eq(collectionItems.userId, userId))
		.orderBy(collectionItems.cardName, collectionItems.id);
	const wishRows = await db
		.select({
			cardName: wishlistItems.cardName,
			printingId: wishlistItems.printingId,
			set: printings.setCode,
			cn: printings.collectorNumber,
			foil: wishlistItems.foil,
			belowCents: wishlistItems.belowCents,
			dropPercent: wishlistItems.dropPercent,
			addedAt: wishlistItems.addedAt
		})
		.from(wishlistItems)
		.leftJoin(printings, eq(printings.id, wishlistItems.printingId))
		.where(eq(wishlistItems.userId, userId))
		.orderBy(wishlistItems.cardName, wishlistItems.id);
	const searchRows = await db
		.select()
		.from(savedSearches)
		.where(eq(savedSearches.userId, userId))
		.orderBy(savedSearches.createdAt, savedSearches.id);
	const alertRows = await db
		.select()
		.from(notifications)
		.where(eq(notifications.userId, userId))
		.orderBy(notifications.createdAt, notifications.id);
	const devices = await db
		.select({ id: pushSubscriptions.id })
		.from(pushSubscriptions)
		.where(eq(pushSubscriptions.userId, userId));
	const feedbackRows = await db
		.select()
		.from(feedback)
		.where(eq(feedback.userId, userId))
		.orderBy(feedback.createdAt, feedback.id);
	return {
		version: 1,
		exportedAt: now.toISOString(),
		account: {
			displayName: user.displayName,
			createdAt: user.createdAt.toISOString(),
			providers: providerRows.map((a) => ({
				provider: a.provider,
				providerUserId: a.providerUserId,
				linkedAt: a.createdAt.toISOString()
			}))
		},
		decks: deckRows.map((d) => ({
			id: d.id,
			name: d.name,
			format: d.format,
			description: d.description,
			visibility: d.visibility,
			tags: d.tags,
			createdAt: d.createdAt.toISOString(),
			updatedAt: d.updatedAt.toISOString(),
			cards: cardRows
				.filter((c) => c.deckId === d.id)
				.map((c) => ({
					board: c.board,
					cardName: c.cardName,
					oracleId: c.oracleId,
					printingId: c.printingId,
					quantity: c.quantity,
					addedAt: c.addedAt.toISOString()
				}))
		})),
		collection: itemRows.map((i) => ({
			cardName: i.cardName,
			printingId: i.printingId,
			set: i.set,
			collectorNumber: i.cn,
			finish: i.finish,
			lang: i.lang,
			condition: i.condition,
			quantity: i.quantity,
			addedAt: i.addedAt.toISOString(),
			updatedAt: i.updatedAt.toISOString()
		})),
		wishlist: wishRows.map((w) => ({
			cardName: w.cardName,
			printingId: w.printingId,
			set: w.set,
			collectorNumber: w.cn,
			foil: w.foil,
			belowCents: w.belowCents,
			dropPercent: w.dropPercent,
			addedAt: w.addedAt.toISOString()
		})),
		notifications: alertRows.map((n) => ({
			kind: n.kind,
			payload: n.payload,
			createdAt: n.createdAt.toISOString(),
			readAt: n.readAt?.toISOString() ?? null
		})),
		pushDevices: devices.length,
		savedSearches: searchRows.map((s) => ({
			name: s.name,
			query: s.query,
			alert: s.alert,
			createdAt: s.createdAt.toISOString()
		})),
		feedback: feedbackRows.map((f) => ({
			createdAt: f.createdAt.toISOString(),
			kind: f.kind,
			message: f.message,
			contact: f.contact,
			page: f.page,
			status: f.status
		}))
	};
}

/** Deletes the user and, in cascade, providers, sessions, decks, collection and feedback (§8). Immediate. */
export async function deleteUser(db: Db, userId: string): Promise<void> {
	await db.delete(users).where(eq(users.id, userId));
}
