import { isHttpError, isRedirect } from '@sveltejs/kit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '../../src/lib/server/auth/session.ts';
import { signIn } from '../../src/lib/server/auth/users.ts';
import type { Db } from '../../src/lib/server/db/client.ts';
import type { SearchIndex } from '../../src/lib/server/index/build.ts';
import { saveWish } from '../../src/lib/server/wishlist/repo.ts';
import { useSeededDb } from './seed';

const state = vi.hoisted(() => ({
	index: null as SearchIndex | null,
	db: null as unknown,
	sql: null as unknown
}));
vi.mock('$app/env/private', () => ({
	CARDMARKET_AFFILIATE_PARAMS: undefined,
	CARDTRADER_AFFILIATE_PARAMS: undefined
}));
vi.mock('#lib/server/index/holder.ts', () => ({ getIndex: () => state.index }));
vi.mock('#lib/server/db/index.ts', () => ({
	get db() {
		return state.db;
	},
	get sql() {
		return state.sql;
	}
}));

const wishlistPage = await import('../../src/routes/wishlist/+page.server.ts');
const buyPage = await import('../../src/routes/buy/+page.server.ts');

const seeded = useSeededDb();
let db: Db;
beforeEach(() => {
	const { ctx, index } = seeded();
	state.index = index;
	state.db = db = ctx.db as Db;
	state.sql = ctx.sql;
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
function event(path: string, viewer: SessionUser | null, body?: Record<string, string>) {
	return {
		url: new URL(path, ORIGIN),
		params: {},
		locals: { user: viewer, sessionId: null },
		setHeaders: () => {},
		request: new Request(
			new URL(path, ORIGIN),
			body ? { method: 'POST', body: new URLSearchParams(body) } : {}
		)
	};
}
async function outcome(run: () => unknown) {
	try {
		return { value: await run() };
	} catch (err) {
		if (isRedirect(err)) return { redirect: err.location, status: err.status };
		if (isHttpError(err)) return { error: err.status };
		throw err;
	}
}

const bolt = () => state.index!.cards.find((c) => c.name === 'Lightning Bolt')!;
const wishRow = (over: Record<string, unknown> = {}) => ({
	oracleId: bolt().oracleId,
	cardName: 'Lightning Bolt',
	printingId: null as string | null,
	foil: false,
	belowCents: null as number | null,
	dropPercent: null as number | null,
	baseCents: null as number | null,
	...over
});

type Item = {
	id: number;
	name: string;
	gone: boolean;
	anyPrinting: boolean;
	ct: number | null;
	trend: unknown;
};

describe('/wishlist', () => {
	it('asks to sign in', async () => {
		const result = await outcome(() => wishlistPage.load(event('/it/wishlist', null) as never));
		expect(result).toMatchObject({ status: 303 });
		expect((result as { redirect: string }).redirect).toMatch(/\/login\?next=/);
	});

	it('lists the rows with their prices; a card gone from the index stays, without a price', async () => {
		const alice = await user('alice');
		const printing = bolt().printings.find(
			(p) => p.lang === 'en' && p.finishes.includes('nonfoil')
		)!;
		const before = {
			ct: printing.ctNonfoil,
			cm: printing.trendPriceNonfoil,
			trend: printing.priceTrend
		};
		printing.ctNonfoil = 1.2;
		printing.trendPriceNonfoil = 1.5;
		printing.priceTrend = { change: 0.25, days: 30, source: 'cardmarket' };
		try {
			await saveWish(db, alice.id, wishRow({ printingId: printing.id, belowCents: 450 }));
			await saveWish(
				db,
				alice.id,
				wishRow({ oracleId: '00000000-0000-4000-8000-00000000dead', cardName: 'Gone' })
			);
			await seeded().ctx
				.sql`UPDATE wishlist_items SET triggered = true, triggered_at = now() WHERE card_name = 'Lightning Bolt'`;
			const { value } = await outcome(() =>
				wishlistPage.load(event('/it/wishlist', alice) as never)
			);
			const page = value as { items: Item[]; triggeredCount: number };
			expect(page.triggeredCount).toBe(1);
			const [gone, mine] = [
				page.items.find((i) => i.name === 'Gone')!,
				page.items.find((i) => i.name === 'Lightning Bolt')!
			];
			expect(gone).toMatchObject({ gone: true, ct: null });
			expect(mine).toMatchObject({
				gone: false,
				anyPrinting: false,
				ct: 1.2,
				trend: { change: 0.25 }
			});
		} finally {
			printing.ctNonfoil = before.ct;
			printing.trendPriceNonfoil = before.cm;
			printing.priceTrend = before.trend;
		}
	});

	it("changes the thresholds (armed again) and removes only one's own rows", async () => {
		const alice = await user('alice');
		const bob = await user('bob');
		const saved = await saveWish(db, alice.id, wishRow({ belowCents: 450 }));
		if (saved.result !== 'ok') throw new Error('limit');
		await seeded().ctx.sql`UPDATE wishlist_items SET triggered = true`;
		const id = String(saved.id);
		await outcome(() =>
			wishlistPage.actions.save(event('/it/wishlist', alice, { id, below: '3', drop: '' }) as never)
		);
		const [row] = await seeded().ctx.sql<{ below_cents: number; triggered: boolean }[]>`
			SELECT below_cents, triggered FROM wishlist_items`;
		expect(row).toEqual({ below_cents: 300, triggered: false });
		const bad = await outcome(() =>
			wishlistPage.actions.save(event('/it/wishlist', alice, { id, below: '0', drop: '' }) as never)
		);
		expect((bad.value as { status: number }).status).toBe(400);
		await outcome(() => wishlistPage.actions.remove(event('/it/wishlist', bob, { id }) as never));
		expect(await seeded().ctx.sql`SELECT 1 FROM wishlist_items`).toHaveLength(1);
		await outcome(() => wishlistPage.actions.remove(event('/it/wishlist', alice, { id }) as never));
		expect(await seeded().ctx.sql`SELECT 1 FROM wishlist_items`).toHaveLength(0);
	});
});

describe('/buy?wishlist=1', () => {
	it('fills the list with one copy of each card of the wishlist', async () => {
		const alice = await user('alice');
		await saveWish(db, alice.id, wishRow());
		await saveWish(db, alice.id, wishRow({ foil: true }));
		const { value } = await outcome(() =>
			buyPage.load(event('/it/buy?wishlist=1', alice) as never)
		);
		expect(value).toMatchObject({ fields: { text: '1 Lightning Bolt' }, wishlist: { count: 1 } });
		const anon = await outcome(() => buyPage.load(event('/it/buy?wishlist=1', null) as never));
		expect(anon.value).toMatchObject({ fields: { text: '' }, wishlist: null });
	});
});
