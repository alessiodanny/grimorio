import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '../../src/lib/server/auth/session.ts';
import { signIn } from '../../src/lib/server/auth/users.ts';
import type { Db } from '../../src/lib/server/db/client.ts';
import { createDeck } from '../../src/lib/server/deck/repo.ts';
import { useSeededDb } from './seed';

const state = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('$app/env/private', () => ({
	ANTHROPIC_API_KEY: undefined,
	SCAN_DAILY_BUDGET_USD: undefined,
	SCAN_EFFORT: undefined,
	SCAN_MODEL: undefined,
	TAPPED_FAKE_TRANSLATOR: undefined
}));
vi.mock('#lib/server/db/index.ts', () => ({
	get db() {
		return state.db;
	}
}));

const page = await import('../../src/routes/scan/+page.server.ts');

const seeded = useSeededDb();
let db: Db;
beforeEach(() => {
	state.db = db = seeded().ctx.db as Db;
});
afterEach(async () => {
	await seeded().ctx.sql`DELETE FROM users`;
});

async function user(id: string): Promise<SessionUser> {
	const r = await signIn(db, 'fake', { id, name: id }, null, 'Player');
	if (!('userId' in r)) throw new Error('no user');
	return { id: r.userId, displayName: id };
}

const headers: Record<string, string>[] = [];
const event = (viewer: SessionUser | null) =>
	({
		url: new URL('/it/scan', 'http://internal.test'),
		params: {},
		locals: { user: viewer, sessionId: null },
		setHeaders: (h: Record<string, string>) => headers.push(h)
	}) as unknown as Parameters<typeof page.load>[0];

describe('/scan load', () => {
	it('explains to visitors without an account', async () => {
		expect(await page.load(event(null))).toEqual({ signedIn: false });
	});

	it('says the scan is off, lists the decks, and is never cached', async () => {
		const me = await user('jace');
		const deck = await createDeck(db, me.id, { name: 'Elfi' });
		if (deck === 'limit') throw new Error('limit');
		const data = await page.load(event(me));
		expect(data).toEqual({
			signedIn: true,
			enabled: false,
			userId: me.id,
			decks: [{ id: deck.id, name: 'Elfi' }]
		});
		expect(headers.at(-1)).toEqual({ 'cache-control': 'private, no-store' });
	});
});
