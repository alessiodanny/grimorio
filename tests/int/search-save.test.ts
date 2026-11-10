import { isRedirect } from '@sveltejs/kit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '../../src/lib/server/auth/session.ts';
import { signIn } from '../../src/lib/server/auth/users.ts';
import type { Db } from '../../src/lib/server/db/client.ts';
import type { SearchIndex } from '../../src/lib/server/index/build.ts';
import { useSeededDb } from './seed';

const state = vi.hoisted(() => ({ index: null as SearchIndex | null, db: null as unknown }));
// the search page reads the private environment (natural-language mode): off here, and no real .env
vi.mock('$app/env/private', () => ({
	ANTHROPIC_API_KEY: undefined,
	NL_DAILY_BUDGET_USD: undefined,
	NL_EFFORT: undefined,
	NL_MODEL: undefined,
	NL_RATE_LIMIT_PER_HOUR: undefined,
	TAPPED_FAKE_TRANSLATOR: undefined,
	SCAN_DAILY_BUDGET_USD: undefined,
	SCAN_EFFORT: undefined,
	SCAN_MODEL: undefined
}));
vi.mock('#lib/server/index/holder.ts', () => ({ getIndex: () => state.index }));
vi.mock('#lib/server/db/index.ts', () => ({
	get db() {
		return state.db;
	}
}));

const searchPage = await import('../../src/routes/search/+page.server.ts');

const seeded = useSeededDb();
let db: Db;
beforeEach(() => {
	const { ctx, index } = seeded();
	state.index = index;
	state.db = db = ctx.db as Db;
});
afterEach(async () => {
	await seeded().ctx.sql`DELETE FROM users`;
});

async function user(id: string): Promise<SessionUser> {
	const r = await signIn(db, 'fake', { id, name: id }, null, 'Player');
	if (!('userId' in r)) throw new Error('no user');
	return { id: r.userId, displayName: id };
}

const ORIGIN = 'http://internal.test:5173';
async function save(path: string, viewer: SessionUser | null, form: Record<string, string>) {
	try {
		return await searchPage.actions.save({
			url: new URL(path, ORIGIN),
			params: {},
			locals: { user: viewer, sessionId: null },
			request: new Request(new URL(path, ORIGIN), {
				method: 'POST',
				body: new URLSearchParams(form)
			})
		} as never);
	} catch (err) {
		if (isRedirect(err)) return { redirect: err.location };
		throw err;
	}
}

const rows = () =>
	seeded().ctx.sql<
		{ name: string; query: string }[]
	>`SELECT name, query FROM saved_searches ORDER BY id`;

describe('/search ?/save (fase 10 §9)', () => {
	it('saves the syntax with its name', async () => {
		const alice = await user('alice');
		expect(
			await save('/it/search?q=t:dragon+c:r', alice, { q: 't:dragon c:r', name: 'Draghi rossi' })
		).toMatchObject({
			save: 'ok',
			id: expect.any(Number)
		});
		expect(await rows()).toEqual([{ name: 'Draghi rossi', query: 't:dragon c:r' }]);
	});

	it('from a natural-language page it saves the syntax, not the sentence', async () => {
		const alice = await user('alice');
		await save('/it/search?q=t:dragon&ai=draghi+rossi', alice, { q: 't:dragon', name: '' });
		// an empty name: the search itself
		expect(await rows()).toEqual([{ name: 't:dragon', query: 't:dragon' }]);
	});

	it('refuses broken or empty searches, long names, and the 21st', async () => {
		const alice = await user('alice');
		for (const form of [
			{ q: 't:(', name: 'Rotta' },
			{ q: '   ', name: 'Vuota' },
			{ q: 't:elf', name: 'x'.repeat(61) }
		])
			expect(await save('/it/search', alice, form), JSON.stringify(form)).toMatchObject({
				status: 400
			});
		for (let i = 0; i < 20; i++) await save('/it/search', alice, { q: 't:elf', name: `E${i}` });
		expect(await save('/it/search', alice, { q: 't:elf', name: 'Troppe' })).toMatchObject({
			status: 422,
			data: { save: 'limit' }
		});
		expect(await rows()).toHaveLength(20);
	});

	it('asks to sign in', async () => {
		const result = await save('/it/search?q=t:elf', null, { q: 't:elf', name: '' });
		expect((result as { redirect: string }).redirect).toMatch(/\/login\?next=/);
	});
});
