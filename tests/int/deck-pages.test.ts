import { isHttpError, isRedirect } from '@sveltejs/kit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '../../src/lib/server/auth/session.ts';
import { deleteUser, signIn } from '../../src/lib/server/auth/users.ts';
import type { Db } from '../../src/lib/server/db/client.ts';
import type { SearchIndex } from '../../src/lib/server/index/build.ts';
import { setItem } from '../../src/lib/server/collection/repo.ts';
import { createDeck, setKey, updateDeck } from '../../src/lib/server/deck/repo.ts';
import { useSeededDb } from './seed';

const state = vi.hoisted(() => ({
	index: null as SearchIndex | null,
	db: null as unknown,
	site: 'https://tapped.example' as string | undefined
}));
vi.mock('$app/env/private', () => ({
	CARDMARKET_AFFILIATE_PARAMS: undefined,
	CARDTRADER_AFFILIATE_PARAMS: undefined
}));
vi.mock('$app/env/public', () => ({
	get PUBLIC_SITE_URL() {
		return state.site;
	}
}));
vi.mock('#lib/server/index/holder.ts', () => ({ getIndex: () => state.index }));
vi.mock('#lib/server/db/index.ts', () => ({
	get db() {
		return state.db;
	}
}));

const decksPage = await import('../../src/routes/decks/+page.server.ts');
const importPage = await import('../../src/routes/decks/import/+page.server.ts');
const deckView = await import('../../src/routes/deck/[id]/[[slug]]/+page.server.ts');
const editorPage = await import('../../src/routes/deck/[id]/edit/+page.server.ts');
const exportRoute = await import('../../src/routes/deck/[id]/export/+server.ts');
const trialRoute = await import('../../src/routes/deck/[id]/prova/+page.server.ts');
const decksSitemap = await import('../../src/routes/sitemap/decks.xml/+server.ts');
const sitemapIndex = await import('../../src/routes/sitemap.xml/+server.ts');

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
function event(
	path: string,
	viewer: SessionUser | null,
	params: object = {},
	body?: Record<string, string>
) {
	const headers: Record<string, string> = {};
	return {
		url: new URL(path, ORIGIN),
		params,
		locals: { user: viewer, sessionId: null },
		setHeaders: (h: Record<string, string>) => Object.assign(headers, h),
		headers,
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

async function burn(owner: SessionUser, visibility: 'private' | 'public' = 'public') {
	const index = state.index!;
	const card = (name: string) => index.cards.find((c) => c.name === name)!;
	const deck = await createDeck(db, owner.id, { name: 'Mono Red Burn', format: 'modern' }, [
		{
			board: 'main',
			oracleId: card('Lightning Bolt').oracleId,
			printingId: null,
			cardName: 'Lightning Bolt',
			quantity: 4
		},
		{
			board: 'main',
			oracleId: card('Shivan Dragon').oracleId,
			printingId: null,
			cardName: 'Shivan Dragon',
			quantity: 2
		},
		{
			board: 'side',
			oracleId: card('Counterspell').oracleId,
			printingId: null,
			cardName: 'Counterspell',
			quantity: 1
		}
	]);
	if (deck === 'limit') throw new Error('limit');
	if (visibility === 'public') await updateDeck(db, owner.id, deck.id, { visibility: 'public' });
	return deck;
}

describe('/decks', () => {
	it('needs a session', async () => {
		expect(await outcome(() => decksPage.load(event('/it/decks', null) as never))).toMatchObject({
			redirect: '/it/login?next=%2Fit%2Fdecks'
		});
	});

	it('lists the decks with count, legality and price', async () => {
		const alice = await user('alice');
		await burn(alice);
		const { value } = await outcome(() => decksPage.load(event('/it/decks', alice) as never));
		expect(value).toMatchObject({
			loading: false,
			decks: [
				{ name: 'Mono Red Burn', slug: 'mono-red-burn', format: 'modern', count: 6, legal: false }
			]
		});
	});

	it('creates a new deck and opens the editor', async () => {
		const alice = await user('alice');
		const { redirect } = await outcome(() =>
			decksPage.actions.create(event('/en/decks', alice) as never)
		);
		expect(redirect).toMatch(/^\/en\/deck\/[0-9A-Za-z]{10}\/edit$/);
	});
});

describe('/decks/import', () => {
	it('previews without saving, then creates the deck', async () => {
		const alice = await user('alice');
		const fields = {
			name: 'Imported',
			format: 'modern',
			text: '4 Lightning Bolt\n2 Fulmine\n1 Nope Card'
		};
		const preview = await outcome(() =>
			importPage.actions.preview(event('/it/decks/import', alice, {}, fields) as never)
		);
		expect(preview.value).toMatchObject({
			fields,
			preview: { counts: { main: 6 }, unresolved: [{ line: 3, raw: '1 Nope Card' }] }
		});
		const [{ n }] = await seeded().ctx.sql`SELECT count(*)::int AS n FROM decks`;
		expect(n).toBe(0);
		const created = await outcome(() =>
			importPage.actions.create(event('/it/decks/import', alice, {}, fields) as never)
		);
		expect(created.redirect).toMatch(/^\/it\/deck\/[0-9A-Za-z]{10}\/imported$/);
		const rows = await seeded().ctx.sql`SELECT card_name, quantity FROM deck_cards`;
		expect(rows.map((r) => `${r.quantity} ${r.card_name}`)).toEqual(['6 Lightning Bolt']);
	});

	it('refuses an empty name and a list with no card', async () => {
		const alice = await user('alice');
		const bad = await outcome(() =>
			importPage.actions.create(
				event(
					'/it/decks/import',
					alice,
					{},
					{ name: '', format: '', text: '4 Lightning Bolt' }
				) as never
			)
		);
		expect(bad.value).toMatchObject({ status: 400, data: { error: 'name' } });
		const nothing = await outcome(() =>
			importPage.actions.create(
				event('/it/decks/import', alice, {}, { name: 'X', format: '', text: '1 Nope' }) as never
			)
		);
		expect(nothing.value).toMatchObject({ status: 400, data: { error: 'nothing' } });
	});
});

describe('/deck/[id]/[[slug]]', () => {
	it('shows a public deck to anyone, with the cover and the facts of the cards', async () => {
		const alice = await user('alice');
		const deck = await burn(alice);
		const e = event(`/it/deck/${deck.id}/mono-red-burn`, null, {
			id: deck.id,
			slug: 'mono-red-burn'
		});
		const { value } = await outcome(() => deckView.load(e as never));
		expect(value).toMatchObject({
			loading: false,
			isOwner: false,
			signedIn: false,
			owner: { displayName: 'alice' },
			deck: { name: 'Mono Red Burn', visibility: 'public' }
		});
		const page = value as {
			entries: { cardName: string; card: { types: string[] } | null }[];
			cover: string | null;
		};
		expect(page.entries.map((x) => x.cardName).sort()).toEqual([
			'Counterspell',
			'Lightning Bolt',
			'Shivan Dragon'
		]);
		expect(page.cover).toMatch(/\/art_crop\//);
		expect(e.headers).toEqual({});
	});

	it('hides private decks from everyone but the owner, as a 404', async () => {
		const alice = await user('alice');
		const bob = await user('bob');
		const deck = await burn(alice, 'private');
		const at = (viewer: SessionUser | null) =>
			outcome(() =>
				deckView.load(
					event(`/it/deck/${deck.id}/mono-red-burn`, viewer, {
						id: deck.id,
						slug: 'mono-red-burn'
					}) as never
				)
			);
		expect(await at(null)).toEqual({ error: 404 });
		expect(await at(bob)).toEqual({ error: 404 });
		expect((await at(alice)).value).toMatchObject({ isOwner: true });
		expect(
			await outcome(() => deckView.load(event('/it/deck/x', null, { id: '../../x' }) as never))
		).toEqual({ error: 404 });
	});

	it('redirects a missing or old slug to the right one', async () => {
		const alice = await user('alice');
		const deck = await burn(alice);
		for (const slug of [undefined, 'old-name'])
			expect(
				await outcome(() =>
					deckView.load(event(`/en/deck/${deck.id}?x=1`, null, { id: deck.id, slug }) as never)
				)
			).toEqual({ redirect: `/en/deck/${deck.id}/mono-red-burn?x=1`, status: 301 });
	});

	it('copies a public deck for a signed-in user', async () => {
		const alice = await user('alice');
		const bob = await user('bob');
		const deck = await burn(alice);
		const { redirect } = await outcome(() =>
			deckView.actions.copy(
				event(`/it/deck/${deck.id}/mono-red-burn`, bob, { id: deck.id }) as never
			)
		);
		expect(redirect).toMatch(/^\/it\/deck\/[0-9A-Za-z]{10}\/mono-red-burn-copia$/);
		expect(
			await outcome(() =>
				deckView.actions.copy(event(`/it/deck/${deck.id}/x`, null, { id: deck.id }) as never)
			)
		).toMatchObject({
			redirect: expect.stringMatching(/^\/it\/login\?next=/)
		});
	});

	it('exports a text file that whoever sees the deck can download', async () => {
		const alice = await user('alice');
		const deck = await burn(alice, 'private');
		const get = (viewer: SessionUser | null, format: string) =>
			outcome(() =>
				exportRoute.GET(
					event(`/it/deck/${deck.id}/export?format=${format}`, viewer, { id: deck.id }) as never
				)
			);
		const { value } = await get(alice, 'arena');
		const res = value as Response;
		expect(res.headers.get('content-disposition')).toBe(
			'attachment; filename="mono-red-burn-arena.txt"'
		);
		expect(await res.text()).toBe(
			'Deck\n4 Lightning Bolt\n2 Shivan Dragon\n\nSideboard\n1 Counterspell\n'
		);
		expect(await get(null, 'arena')).toEqual({ error: 404 });
		expect(await get(alice, 'pdf')).toEqual({ error: 404 });
	});
});

describe('collection and decks', () => {
	it('tells the owner, and only the owner, the copies owned of the deck’s cards', async () => {
		const alice = await user('alice');
		const bob = await user('bob');
		const deck = await burn(alice);
		const bolt = state.index!.cards.find((c) => c.name === 'Lightning Bolt')!;
		await setItem(db, alice.id, {
			oracleId: bolt.oracleId,
			printingId: bolt.printings[0].id,
			cardName: bolt.name,
			finish: bolt.printings[0].finishes[0],
			lang: 'en',
			condition: 'NM',
			quantity: 3
		});
		const view = (viewer: SessionUser | null) =>
			outcome(() =>
				deckView.load(
					event(`/it/deck/${deck.id}/mono-red-burn`, viewer, {
						id: deck.id,
						slug: 'mono-red-burn'
					}) as never
				)
			);
		expect((await view(alice)).value).toMatchObject({
			owned: { [bolt.oracleId]: 3 },
			affiliate: {}
		});
		expect((await view(bob)).value).toMatchObject({ owned: null, affiliate: null });
		expect((await view(null)).value).toMatchObject({ owned: null });
		const editor = await outcome(() =>
			editorPage.load(event(`/it/deck/${deck.id}/edit`, alice, { id: deck.id }) as never)
		);
		expect(editor.value).toMatchObject({ owned: { [bolt.oracleId]: 3 } });
	});
});

describe('/deck/[id]/edit', () => {
	it('opens for the owner only, with fields, rows and formats', async () => {
		const alice = await user('alice');
		const bob = await user('bob');
		const deck = await burn(alice);
		const at = (viewer: SessionUser | null) =>
			outcome(() =>
				editorPage.load(event(`/it/deck/${deck.id}/edit`, viewer, { id: deck.id }) as never)
			);
		expect((await at(alice)).value).toMatchObject({
			loading: false,
			id: deck.id,
			slug: 'mono-red-burn',
			fields: { name: 'Mono Red Burn', format: 'modern', visibility: 'public' }
		});
		expect(((await at(alice)).value as { rows: unknown[] }).rows).toHaveLength(3);
		expect(await at(bob)).toEqual({ error: 404 }); // public, but not hers to edit
		expect((await at(null)).redirect).toMatch(/^\/it\/login\?next=/);
	});
});

describe('decks sitemap', () => {
	it('lists public decks only, and the index points to it only when there is one', async () => {
		const call = (handler: (e: never) => unknown, path: string) =>
			handler({ url: new URL(path, ORIGIN), params: {} } as never) as Promise<Response>;
		expect(await (await call(sitemapIndex.GET, '/sitemap.xml')).text()).not.toContain('decks.xml');

		const alice = await user('alice');
		const open = await burn(alice);
		const hidden = await burn(alice, 'private');
		expect(await (await call(sitemapIndex.GET, '/sitemap.xml')).text()).toContain(
			'<loc>https://tapped.example/sitemap/decks.xml</loc>'
		);
		const xml = await (await call(decksSitemap.GET, '/sitemap/decks.xml')).text();
		expect(xml).toContain(`<loc>https://tapped.example/it/deck/${open.id}/mono-red-burn</loc>`);
		expect(xml).toContain(`<loc>https://tapped.example/en/deck/${open.id}/mono-red-burn</loc>`);
		expect(xml).toMatch(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
		expect(xml).not.toContain(hidden.id);

		await deleteUser(db, alice.id);
		expect(await (await call(decksSitemap.GET, '/sitemap/decks.xml')).text()).not.toContain(
			open.id
		);
	});
});

describe('/deck/[id]/prova', () => {
	const row = (
		name: string,
		quantity: number,
		board: 'main' | 'side' | 'commander' | 'maybe' = 'main'
	) => {
		const card = state.index!.cards.find((c) => c.name === name)!;
		return { board, oracleId: card.oracleId, printingId: null, cardName: name, quantity };
	};
	const trial = (id: string, viewer: SessionUser | null) =>
		outcome(() => trialRoute.load(event(`/it/deck/${id}/prova`, viewer, { id }) as never));
	type Card = { name: string; image: string | null; mana: unknown; key: boolean; quantity: number };
	type Page = {
		trial: { cards: Card[]; commanders: Card[]; colors: string[] };
		copies: number;
		unknown: number;
		isOwner: boolean;
	};

	it('a public deck for anyone: the main deck only, what makes mana, small images', async () => {
		const alice = await user('alice');
		const deck = await createDeck(db, alice.id, { name: 'Anelli', visibility: 'public' }, [
			row('Sol Ring', 4),
			row('Lightning Bolt', 4),
			row('Forest', 20),
			row('Counterspell', 2, 'side'),
			row('Shivan Dragon', 1, 'maybe')
		]);
		if (deck === 'limit') throw new Error('limit');
		const e = event(`/it/deck/${deck.id}/prova`, null, { id: deck.id });
		const { value } = await outcome(() => trialRoute.load(e as never));
		const page = value as Page;
		expect(page).toMatchObject({ loading: false, isOwner: false, copies: 28, unknown: 0 });
		expect(page.trial.cards.map((c) => c.name).sort()).toEqual([
			'Forest',
			'Lightning Bolt',
			'Sol Ring'
		]);
		const sol = page.trial.cards.find((c) => c.name === 'Sol Ring')!;
		expect(sol.mana).toEqual({ kind: 'rock', colors: ['C'], amount: 2 });
		expect(sol.image).toMatch(/\/small\//);
		expect(page.trial.commanders).toEqual([]);
		expect(e.headers['cache-control']).toBe('private, no-store');
	});

	it("somebody else's private deck is a 404", async () => {
		const alice = await user('alice');
		const bob = await user('bob');
		const deck = await createDeck(db, alice.id, { name: 'Segreto' }, [row('Forest', 10)]);
		if (deck === 'limit') throw new Error('limit');
		expect(await trial(deck.id, bob)).toEqual({ error: 404 });
		expect(await trial(deck.id, null)).toEqual({ error: 404 });
		expect((await trial(deck.id, alice)).value).toMatchObject({ isOwner: true });
		expect(await trial('nope', alice)).toEqual({ error: 404 });
	});

	it('stars, the commander aside, cards no longer in the index', async () => {
		const alice = await user('alice');
		const gone = '00000000-0000-4000-8000-00000000dead';
		const deck = await createDeck(db, alice.id, { name: 'Atraxa' }, [
			row("Atraxa, Praetors' Voice", 1, 'commander'),
			row('Sol Ring', 1),
			row('Forest', 30),
			{ board: 'main', oracleId: gone, printingId: null, cardName: 'Gone', quantity: 3 }
		]);
		if (deck === 'limit') throw new Error('limit');
		await setKey(db, alice.id, deck.id, row('Sol Ring', 1).oracleId, true);
		const page = (await trial(deck.id, alice)).value as Page;
		expect(page.trial.commanders.map((c) => c.name)).toEqual(["Atraxa, Praetors' Voice"]);
		expect(page.trial.commanders[0].key).toBe(false);
		expect(page.trial.cards.find((c) => c.name === 'Sol Ring')!.key).toBe(true);
		expect(page.unknown).toBe(3);
		expect(page.copies).toBe(31);
		// the colours of the deck: Atraxa's identity
		expect([...page.trial.colors].sort()).toEqual(['B', 'G', 'U', 'W']);
	});

	it('a deck with only a sideboard: no cards, no error', async () => {
		const alice = await user('alice');
		const deck = await createDeck(db, alice.id, { name: 'Solo side' }, [
			row('Counterspell', 4, 'side')
		]);
		if (deck === 'limit') throw new Error('limit');
		expect((await trial(deck.id, alice)).value).toMatchObject({
			copies: 0,
			unknown: 0,
			trial: { cards: [], commanders: [], colors: ['C'] }
		});
	});

	it('adventure and split cards cost one half, not both', async () => {
		const alice = await user('alice');
		const deck = await createDeck(db, alice.id, { name: 'Metà' }, [
			row('Bonecrusher Giant // Stomp', 4),
			row('Fire // Ice', 4),
			row('Forest', 10)
		]);
		if (deck === 'limit') throw new Error('limit');
		const page = (await trial(deck.id, alice)).value as Page & {
			trial: { cards: Array<Card & { cmc: number; cost: unknown }> };
		};
		const byName = (name: string) => page.trial.cards.find((c) => c.name === name)!;
		expect(byName('Bonecrusher Giant // Stomp')).toMatchObject({
			cmc: 3,
			cost: { generic: 2, pips: [['R']] }
		});
		expect(byName('Fire // Ice')).toMatchObject({ cmc: 2, cost: { generic: 1, pips: [['R']] } });
	});
});
