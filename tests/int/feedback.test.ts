import { describe, expect, it } from 'vitest';
import { isAdmin } from '../../src/lib/server/auth/admin.ts';
import { deleteUser, exportUser } from '../../src/lib/server/auth/users.ts';
import {
	deleteFeedback,
	listFeedback,
	purgeFeedback,
	saveFeedback,
	setFeedbackStatus,
	siteNumbers
} from '../../src/lib/server/feedback/repo.ts';
import { withTestDb, type TestDbContext } from './setup';

async function user(sql: TestDbContext['sql'], name: string) {
	const [{ id }] = await sql<{ id: string }[]>`
		INSERT INTO users (display_name) VALUES (${name}) RETURNING id`;
	return id;
}

describe('feedback', () => {
	it('stored, listed newest first with the sender name, marked and deleted', async () => {
		await withTestDb(async ({ db, sql }) => {
			const anna = await user(sql, 'Anna');
			await saveFeedback(db, {
				kind: 'idea',
				message: 'Un filtro per artista',
				contact: null,
				page: '/it',
				locale: 'it',
				userId: null
			});
			await saveFeedback(db, {
				kind: 'problem',
				message: 'Il carrello è vuoto',
				contact: 'anna@example.com',
				page: '/it/buy',
				locale: 'it',
				userId: anna
			});
			const all = await listFeedback(db, 'all');
			expect(all.map((f) => [f.message, f.user, f.status])).toEqual([
				['Il carrello è vuoto', 'Anna', 'new'],
				['Un filtro per artista', null, 'new']
			]);
			expect(await siteNumbers(db)).toMatchObject({ users: 1, newFeedback: 2 });

			expect(await setFeedbackStatus(db, all[0].id, 'done')).toBe(true);
			expect((await listFeedback(db, 'new')).map((f) => f.message)).toEqual([
				'Un filtro per artista'
			]);
			expect(await deleteFeedback(db, all[1].id)).toBe(true);
			expect(await deleteFeedback(db, all[1].id)).toBe(false);
			expect(await setFeedbackStatus(db, 999999, 'read')).toBe(false);
		});
	});

	it('the database refuses a page of another site and a message too long', async () => {
		await withTestDb(async ({ db }) => {
			const base = { kind: 'idea' as const, contact: null, locale: 'en' as const, userId: null };
			await expect(
				saveFeedback(db, { ...base, message: 'x', page: '//evil.example' })
			).rejects.toThrow();
			await expect(
				saveFeedback(db, { ...base, message: 'x'.repeat(2001), page: null })
			).rejects.toThrow();
		});
	});

	it('goes after 12 months, with the account, and is in the export of the sender', async () => {
		await withTestDb(async ({ db, sql }) => {
			const bruno = await user(sql, 'Bruno');
			await saveFeedback(db, {
				kind: 'other',
				message: 'Ciao',
				contact: null,
				page: null,
				locale: 'it',
				userId: bruno
			});
			await sql`
				INSERT INTO feedback (kind, message, locale, created_at)
				VALUES ('idea', 'Vecchia', 'it', now() - interval '400 days')`;
			expect(await purgeFeedback(sql)).toBe(1);

			const exported = await exportUser(db, bruno);
			expect(exported.feedback).toMatchObject([{ kind: 'other', message: 'Ciao', status: 'new' }]);
			await deleteUser(db, bruno);
			expect(await listFeedback(db, 'all')).toEqual([]);
		});
	});
});

describe('isAdmin', () => {
	it('the user with one of the listed sign-in accounts', async () => {
		await withTestDb(async ({ db, sql }) => {
			const owner = await user(sql, 'Owner');
			const other = await user(sql, 'Other');
			await sql`
				INSERT INTO accounts (provider, provider_user_id, user_id) VALUES
					('google', 'g-owner', ${owner}),
					('google', 'g-other', ${other})`;
			const admins = [{ provider: 'google', id: 'g-owner' }];
			expect(await isAdmin(db, owner, admins)).toBe(true);
			expect(await isAdmin(db, other, admins)).toBe(false);
			expect(await isAdmin(db, null, admins)).toBe(false);
			expect(await isAdmin(db, owner, [])).toBe(false);
			// the same id with another provider is someone else
			expect(await isAdmin(db, owner, [{ provider: 'discord', id: 'g-owner' }])).toBe(false);
		});
	});
});
