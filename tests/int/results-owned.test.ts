import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '../../src/lib/server/auth/session.ts';
import { signIn } from '../../src/lib/server/auth/users.ts';
import { setItem } from '../../src/lib/server/collection/repo.ts';
import type { Db } from '../../src/lib/server/db/client.ts';
import type { SearchIndex } from '../../src/lib/server/index/build.ts';
import { ownedOnPage } from '../../src/lib/server/pages/owned.ts';
import { useSeededDb } from './seed';

const state = vi.hoisted(() => ({ index: null as SearchIndex | null, db: null as unknown }));
vi.mock('#lib/server/index/holder.ts', () => ({ getIndex: () => state.index }));
vi.mock('#lib/server/db/index.ts', () => ({
	get db() {
		return state.db;
	}
}));
const setPage = await import('../../src/routes/sets/[code]/+page.server.ts');

const seeded = useSeededDb();
let db: Db;
let index: SearchIndex;
beforeEach(() => {
	const s = seeded();
	state.index = index = s.index;
	state.db = db = s.ctx.db as Db;
});
afterEach(async () => {
	await seeded().ctx.sql`DELETE FROM users`;
});

async function user(id: string): Promise<SessionUser> {
	const r = await signIn(db, 'fake', { id, name: id }, null, 'Player');
	if (!('userId' in r)) throw new Error('no user');
	return { id: r.userId, displayName: id };
}

async function own(who: SessionUser, name: string, quantity: number) {
	const card = index.cards.find((c) => c.name === name)!;
	const p = card.printings[0];
	await setItem(db, who.id, {
		oracleId: card.oracleId,
		printingId: p.id,
		cardName: card.name,
		finish: p.finishes[0],
		lang: 'en',
		condition: 'NM',
		quantity
	});
	return card.oracleId;
}

describe('owned cards in the results', () => {
	it('counts only the cards of the page, of the signed-in user', async () => {
		const alice = await user('alice');
		const bob = await user('bob');
		const bolt = await own(alice, 'Lightning Bolt', 3);
		const ring = await own(alice, 'Sol Ring', 1);
		await own(bob, 'Counterspell', 5);
		expect(await ownedOnPage(db, alice, [{ oracleId: bolt }, { oracleId: bolt }])).toEqual({
			[bolt]: 3
		});
		expect(await ownedOnPage(db, null, [{ oracleId: bolt }])).toBeNull();
		expect(await ownedOnPage(db, bob, [{ oracleId: bolt }, { oracleId: ring }])).toEqual({});
	});

	it('come with the results of a set page', async () => {
		const alice = await user('alice');
		const bolt = await own(alice, 'Lightning Bolt', 2);
		const load = (viewer: SessionUser | null) =>
			setPage.load({
				params: { code: 'fdc' },
				url: new URL('http://internal.test/it/sets/fdc'),
				setHeaders: () => {},
				locals: { user: viewer, sessionId: null }
			} as never) as Promise<{ owned: Record<string, number> | null }>;
		expect((await load(alice)).owned).toEqual({ [bolt]: 2 });
		expect((await load(null)).owned).toBeNull();
	});
});
