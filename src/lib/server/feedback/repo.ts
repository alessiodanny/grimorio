/**
 * Suggestions and reports (spec fase 8): reading the form, storing, the owner's list and its actions,
 * the site numbers of the owner's page, retention. No IP address is ever stored.
 */
import type postgres from 'postgres';
import { count, desc, eq, sql } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import {
	collectionItems,
	decks,
	feedback,
	users,
	type FeedbackKind,
	type FeedbackStatus
} from '../db/schema.ts';
import { createRateLimiter } from '../rate-limit.ts';

export const FEEDBACK_LIMITS = {
	message: 2000,
	contact: 200,
	page: 300,
	perHour: 5,
	list: 200,
	retentionDays: 365
} as const;

export const FEEDBACK_KINDS: readonly FeedbackKind[] = ['idea', 'problem', 'other'];
export const FEEDBACK_STATUSES: readonly FeedbackStatus[] = ['new', 'read', 'done'];

/** Per IP, in memory only (§2). */
export const feedbackLimiter = createRateLimiter({
	limit: FEEDBACK_LIMITS.perHour,
	windowMs: 60 * 60 * 1000
});

export const isFeedbackKind = (value: unknown): value is FeedbackKind =>
	FEEDBACK_KINDS.includes(value as FeedbackKind);

/** A path of this site (`/it/buy?x=1`), or null: never another site (`//evil`, `https:`). */
export function safePage(raw: unknown): string | null {
	if (typeof raw !== 'string') return null;
	const page = raw.trim();
	if (!page.startsWith('/') || page.startsWith('//') || page.length > FEEDBACK_LIMITS.page)
		return null;
	return /[\\\s\p{Cc}]/u.test(page) ? null : page;
}

export interface FeedbackInput {
	kind: FeedbackKind;
	message: string;
	contact: string | null;
	page: string | null;
}

export type FeedbackFormError = 'empty' | 'too-long' | 'contact-too-long';

/** The form's fields, cleaned (§4); the decoy field is checked by the caller. */
export function readFeedbackForm(
	form: FormData
): { ok: true; value: FeedbackInput } | { ok: false; error: FeedbackFormError } {
	const text = (name: string) => {
		const value = form.get(name);
		return typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim() : '';
	};
	const kind = form.get('kind');
	const message = text('message');
	const contact = text('contact');
	if (!message) return { ok: false, error: 'empty' };
	if ([...message].length > FEEDBACK_LIMITS.message) return { ok: false, error: 'too-long' };
	if ([...contact].length > FEEDBACK_LIMITS.contact)
		return { ok: false, error: 'contact-too-long' };
	return {
		ok: true,
		value: {
			kind: isFeedbackKind(kind) ? kind : 'idea',
			message,
			contact: contact || null,
			page: safePage(form.get('page'))
		}
	};
}

export async function saveFeedback(
	db: Db,
	input: FeedbackInput & { locale: 'it' | 'en'; userId: string | null }
): Promise<void> {
	await db.insert(feedback).values(input);
}

export interface FeedbackItem {
	id: number;
	createdAt: string;
	kind: FeedbackKind;
	status: FeedbackStatus;
	message: string;
	contact: string | null;
	page: string | null;
	locale: string;
	/** The display name, when the sender was signed in. */
	user: string | null;
}

/** Newest first, at most `FEEDBACK_LIMITS.list`; only the new ones unless `all`. */
export async function listFeedback(db: Db, which: 'new' | 'all'): Promise<FeedbackItem[]> {
	const rows = await db
		.select({
			id: feedback.id,
			createdAt: feedback.createdAt,
			kind: feedback.kind,
			status: feedback.status,
			message: feedback.message,
			contact: feedback.contact,
			page: feedback.page,
			locale: feedback.locale,
			user: users.displayName
		})
		.from(feedback)
		.leftJoin(users, eq(users.id, feedback.userId))
		.where(which === 'new' ? eq(feedback.status, 'new') : undefined)
		.orderBy(desc(feedback.createdAt), desc(feedback.id))
		.limit(FEEDBACK_LIMITS.list);
	return rows.map((r) => ({ ...r, createdAt: new Date(r.createdAt).toISOString() }));
}

export async function setFeedbackStatus(
	db: Db,
	id: number,
	status: FeedbackStatus
): Promise<boolean> {
	const rows = await db
		.update(feedback)
		.set({ status })
		.where(eq(feedback.id, id))
		.returning({ id: feedback.id });
	return rows.length > 0;
}

export async function deleteFeedback(db: Db, id: number): Promise<boolean> {
	const rows = await db.delete(feedback).where(eq(feedback.id, id)).returning({ id: feedback.id });
	return rows.length > 0;
}

export interface SiteNumbers {
	users: number;
	decks: number;
	collections: number;
	newFeedback: number;
}

/** The numbers at the top of the owner's page (§5). */
export async function siteNumbers(db: Db): Promise<SiteNumbers> {
	const [[u], [d], [c], [f]] = await Promise.all([
		db.select({ n: count() }).from(users),
		db.select({ n: count() }).from(decks),
		db
			.select({ n: sql<number>`count(DISTINCT ${collectionItems.userId})::int` })
			.from(collectionItems),
		db.select({ n: count() }).from(feedback).where(eq(feedback.status, 'new'))
	]);
	return { users: u.n, decks: d.n, collections: c.n, newFeedback: f.n };
}

/** Retention (§2): suggestions older than 12 months go. Runs with the nightly price job. */
export async function purgeFeedback(sql: postgres.Sql, now: Date = new Date()): Promise<number> {
	const result = await sql`
		DELETE FROM feedback
		WHERE created_at < ${now.toISOString()}::timestamptz - make_interval(days => ${FEEDBACK_LIMITS.retentionDays})`;
	return result.count;
}
