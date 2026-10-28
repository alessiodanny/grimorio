/**
 * Sessions (spec fase 4 §4.3). The cookie carries a random token; the database keeps only its SHA-256,
 * so whoever reads a backup cannot use a session. 30 days, renewed when fewer than 15 are left.
 */
import { createHash } from 'node:crypto';
import { and, eq, gt } from 'drizzle-orm';
import type postgres from 'postgres';
import type { Db } from '../db/client.ts';
import { sessions, users } from '../db/schema.ts';

export const SESSION_COOKIE = 'tapped_session';
const DAY_MS = 86_400_000;
export const SESSION_DAYS = 30;
const RENEW_BELOW_DAYS = 15;

export interface SessionUser {
	id: string;
	displayName: string;
}

export interface ValidSession {
	user: SessionUser;
	sessionId: string;
	expiresAt: Date;
	/** The expiry moved forward: the cookie must be written again. */
	renewed: boolean;
}

/** 32 random bytes, base64url (43 characters). */
export function newSessionToken(): string {
	return Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
}

/** Session id stored in the database: SHA-256 of the token, hex. */
export const sessionIdOf = (token: string) => createHash('sha256').update(token).digest('hex');

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export async function createSession(
	db: Db,
	userId: string,
	now: Date = new Date()
): Promise<{ token: string; expiresAt: Date }> {
	const token = newSessionToken();
	const expiresAt = new Date(now.getTime() + SESSION_DAYS * DAY_MS);
	await db.insert(sessions).values({ id: sessionIdOf(token), userId, expiresAt, createdAt: now });
	return { token, expiresAt };
}

/** The session of a cookie token, or null (unknown, malformed or expired: an expired one is deleted). */
export async function validateSession(
	db: Db,
	token: string,
	now: Date = new Date()
): Promise<ValidSession | null> {
	if (!TOKEN_RE.test(token)) return null;
	const sessionId = sessionIdOf(token);
	const [row] = await db
		.select({
			userId: users.id,
			displayName: users.displayName,
			expiresAt: sessions.expiresAt
		})
		.from(sessions)
		.innerJoin(users, eq(users.id, sessions.userId))
		.where(eq(sessions.id, sessionId));
	if (!row) return null;
	if (row.expiresAt.getTime() <= now.getTime()) {
		await db.delete(sessions).where(eq(sessions.id, sessionId));
		return null;
	}
	let expiresAt = row.expiresAt;
	let renewed = false;
	if (expiresAt.getTime() - now.getTime() < RENEW_BELOW_DAYS * DAY_MS) {
		expiresAt = new Date(now.getTime() + SESSION_DAYS * DAY_MS);
		// `gt`: a session deleted meanwhile (logout elsewhere) is not revived
		await db
			.update(sessions)
			.set({ expiresAt })
			.where(and(eq(sessions.id, sessionId), gt(sessions.expiresAt, now)));
		renewed = true;
	}
	return {
		user: { id: row.userId, displayName: row.displayName },
		sessionId,
		expiresAt,
		renewed
	};
}

export async function invalidateSession(db: Db, sessionId: string): Promise<void> {
	await db.delete(sessions).where(eq(sessions.id, sessionId));
}

/** "Sign out everywhere" (§4.3). */
export async function invalidateUserSessions(db: Db, userId: string): Promise<void> {
	await db.delete(sessions).where(eq(sessions.userId, userId));
}

/** Expired sessions, deleted by the nightly job (the others go on first use). */
export async function purgeSessions(sql: postgres.Sql, now: Date = new Date()): Promise<number> {
	const result =
		await sql`DELETE FROM sessions WHERE expires_at <= ${now.toISOString()}::timestamptz`;
	return result.count;
}
