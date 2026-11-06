import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '../../src/lib/server/auth/session.ts';
import { signIn } from '../../src/lib/server/auth/users.ts';
import { setItem } from '../../src/lib/server/collection/repo.ts';
import { saveWish } from '../../src/lib/server/wishlist/repo.ts';
import type { Db } from '../../src/lib/server/db/client.ts';
import type { SearchIndex } from '../../src/lib/server/index/build.ts';
import { useSeededDb } from './seed';

const state = vi.hoisted(() => ({ index: null as SearchIndex | null, db: null as unknown }));
vi.mock('$app/env/public', () => ({ PUBLIC_SITE_URL: undefined }));
vi.mock('$app/env/private', () => ({
	CARDMARKET_AFFILIATE_PARAMS: undefined,
	CARDTRADER_AFFILIATE_PARAMS: undefined
}));
vi.mock('#lib/server/index/holder.ts', () => ({ getIndex: () => state.index }));
vi.mock('#lib/server/db/index.ts', () => ({
	get db() {
		return state.db;
	}
}));
const card = await import('../../src/routes/card/[set]/[number]/[[lang]]/+page.server.ts');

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

const load = (viewer: SessionUser | null) =>
	card.load({
		params: { set: 'fdc', number: '163' },
		url: new URL('http://internal.test/it/card/fdc/163'),
		setHeaders: () => {},
		locals: { user: viewer, sessionId: null }
	} as never) as Promise<{ collection: unknown; wishes: unknown }>;

describe('card page: in your collection', () => {
	it('shows the copies of the signed-in user, of this printing and of the others', async () => {
		const alice = await user('alice');
		const bob = await user('bob');
		const bolt = index.cards.find((c) => c.name === 'Lightning Bolt')!;
		const here = bolt.printings.find((p) => p.set === 'fdc' && p.cn === '163')!;
		const other = bolt.printings.find((p) => p.id !== here.id)!;
		const base = { oracleId: bolt.oracleId, cardName: bolt.name, condition: 'NM' as const };
		await setItem(db, alice.id, {
			...base,
			printingId: here.id,
			finish: 'nonfoil',
			lang: 'it',
			quantity: 2
		});
		await setItem(db, alice.id, {
			...base,
			printingId: other.id,
			finish: other.finishes[0],
			lang: 'en',
			quantity: 3
		});
		await setItem(db, bob.id, {
			...base,
			printingId: here.id,
			finish: 'nonfoil',
			lang: 'en',
			quantity: 9
		});
		expect((await load(alice)).collection).toEqual({
			here: [{ finish: 'nonfoil', lang: 'it', condition: 'NM', quantity: 2 }],
			otherCopies: 3
		});
		expect((await load(null)).collection).toBeNull();
	});
});

describe('card page: in your wishlist (fase 10 §8)', () => {
	it("shows the rows of the signed-in user for this card, nobody else's", async () => {
		const alice = await user('alice');
		const bob = await user('bob');
		const bolt = index.cards.find((c) => c.name === 'Lightning Bolt')!;
		const here = bolt.printings.find((p) => p.set === 'fdc' && p.cn === '163')!;
		const base = {
			oracleId: bolt.oracleId,
			cardName: bolt.name,
			dropPercent: null,
			baseCents: null
		};
		await saveWish(db, alice.id, { ...base, printingId: here.id, foil: false, belowCents: 450 });
		await saveWish(db, alice.id, {
			...base,
			printingId: null,
			foil: true,
			belowCents: null,
			dropPercent: 20
		});
		await saveWish(db, bob.id, { ...base, printingId: null, foil: false, belowCents: 100 });
		expect((await load(alice)).wishes).toEqual([
			{
				id: expect.any(Number),
				printingId: here.id,
				printing: { set: 'fdc', cn: '163', lang: 'en' },
				foil: false,
				belowCents: 450,
				dropPercent: null
			},
			{
				id: expect.any(Number),
				printingId: null,
				printing: null,
				foil: true,
				belowCents: null,
				dropPercent: 20
			}
		]);
		expect((await load(null)).wishes).toBeNull();
	});
});
