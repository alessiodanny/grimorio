/**
 * Every route of accounts and decks (spec fase 4 §4.5), called as nobody, as the owner of a private deck
 * and as another user. A route or handler not in the table makes the test fail: new routes get a row.
 */
import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { isActionFailure, isHttpError, isRedirect, type Cookies } from '@sveltejs/kit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '../../src/lib/server/auth/session.ts';
import { signIn } from '../../src/lib/server/auth/users.ts';
import type { Db } from '../../src/lib/server/db/client.ts';
import type { SearchIndex } from '../../src/lib/server/index/build.ts';
import { createDeck } from '../../src/lib/server/deck/repo.ts';
import { useSeededDb } from './seed';

const state = vi.hoisted(() => ({
	index: null as SearchIndex | null,
	db: null as unknown,
	sql: null as unknown
}));
vi.mock('$app/env/public', () => ({ PUBLIC_SITE_URL: 'https://tapped.example' }));
vi.mock('$app/env/private', () => ({
	GOOGLE_CLIENT_ID: undefined,
	GOOGLE_CLIENT_SECRET: undefined,
	DISCORD_CLIENT_ID: undefined,
	DISCORD_CLIENT_SECRET: undefined,
	TAPPED_FAKE_OAUTH: '1',
	CARDMARKET_AFFILIATE_PARAMS: undefined,
	CARDTRADER_AFFILIATE_PARAMS: undefined,
	ADMIN_ACCOUNTS: undefined,
	VAPID_PUBLIC_KEY: undefined,
	// the search page (fase 10 §9): natural-language mode off
	ANTHROPIC_API_KEY: undefined,
	NL_DAILY_BUDGET_USD: undefined,
	NL_EFFORT: undefined,
	NL_MODEL: undefined,
	NL_RATE_LIMIT_PER_HOUR: undefined,
	TAPPED_FAKE_TRANSLATOR: undefined,
	// the card scan (fase 10 parte H): off, like the natural-language mode
	SCAN_DAILY_BUDGET_USD: undefined,
	SCAN_EFFORT: undefined,
	SCAN_MODEL: undefined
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

const ROUTES_DIR = join(import.meta.dirname, '../../src/routes');
const DIRS = [
	'account',
	'decks',
	'deck',
	'collection',
	'wishlist',
	'search',
	'notifications',
	'api/me',
	'feedback',
	'admin',
	'scan'
];

/** Route files of accounts and decks, relative to src/routes. */
function routeFiles(): string[] {
	const out: string[] = [];
	const walk = (dir: string) => {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			const path = join(dir, entry.name);
			if (entry.isDirectory()) walk(path);
			else if (/^\+(page\.server|server)\.ts$/.test(entry.name))
				out.push(relative(ROUTES_DIR, path));
		}
	};
	for (const dir of DIRS) walk(join(ROUTES_DIR, dir));
	return out.sort();
}

type Outcome = 'ok' | 'login' | number;
type Who = 'anon' | 'owner' | 'other';
type Ctx = { deckId: string; oracleId: string; printingId: string };
interface Row {
	file: string;
	handler: string;
	method?: string;
	path: (c: Ctx) => string;
	params?: (c: Ctx) => Record<string, string>;
	form?: Record<string, string>;
	json?: (c: Ctx) => unknown;
	/** Multipart fields (file uploads). */
	multipart?: Record<string, string>;
	expect: Record<Who, Outcome>;
}

const own = { anon: 'login', owner: 'ok', other: 'ok' } as const; // pages about one's own account or decks
const api = { anon: 401, owner: 'ok', other: 'ok' } as const;
const ownedDeck = { anon: 404, owner: 'ok', other: 404 } as const; // a private deck
const ownedDeckApi = { anon: 401, owner: 'ok', other: 404 } as const;
const id = (c: Ctx) => ({ id: c.deckId });

const TABLE: Row[] = [
	{ file: 'account/+page.server.ts', handler: 'load', path: () => '/it/account', expect: own },
	// alert settings (fase 10 §7.5): one's own
	{
		file: 'account/+page.server.ts',
		handler: 'actions.alerts',
		method: 'POST',
		path: () => '/it/account',
		form: { wishlist: 'on' },
		expect: own
	},
	// saved searches (fase 10 §9): a search of nobody changes nothing, for anyone
	...(['searchRename', 'searchAlert', 'searchSeen', 'searchDelete'].map((action) => ({
		file: 'account/+page.server.ts',
		handler: `actions.${action}`,
		method: 'POST',
		path: () => '/it/account',
		form: { id: '999999999', name: 'Nome', alert: 'on' },
		expect: own
	})) as Row[]),
	...(['rename', 'unlink', 'logoutAll', 'delete'].map((action) => ({
		file: 'account/+page.server.ts',
		handler: `actions.${action}`,
		method: 'POST',
		path: () => '/it/account',
		form: { name: 'New Name', provider: 'fake', confirm: 'yes' },
		// unlinking the only provider is refused, but only for a signed-in user
		expect: action === 'unlink' ? { anon: 'login', owner: 400, other: 400 } : own
	})) as Row[]),
	{
		file: 'account/export/+server.ts',
		handler: 'GET',
		path: () => '/it/account/export',
		expect: own
	},
	// fase 8: anyone may write; the owner's page is a 404 for everyone not in ADMIN_ACCOUNTS (unset here)
	{
		file: 'feedback/+page.server.ts',
		handler: 'load',
		path: () => '/it/feedback',
		expect: { anon: 'ok', owner: 'ok', other: 'ok' }
	},
	{
		file: 'feedback/+page.server.ts',
		handler: 'actions.default',
		method: 'POST',
		path: () => '/it/feedback',
		form: { kind: 'idea', message: '' },
		expect: { anon: 400, owner: 400, other: 400 }
	},
	{
		file: 'admin/feedback/+page.server.ts',
		handler: 'load',
		path: () => '/it/admin/feedback',
		expect: { anon: 404, owner: 404, other: 404 }
	},
	{
		file: 'admin/stats/+page.server.ts',
		handler: 'load',
		path: () => '/it/admin/stats',
		expect: { anon: 404, owner: 404, other: 404 }
	},
	...(['status', 'delete'].map((action) => ({
		file: 'admin/feedback/+page.server.ts',
		handler: `actions.${action}`,
		method: 'POST',
		path: () => '/it/admin/feedback',
		form: { id: '1', status: 'done' },
		expect: { anon: 404, owner: 404, other: 404 }
	})) as Row[]),
	{ file: 'decks/+page.server.ts', handler: 'load', path: () => '/it/decks', expect: own },
	{
		file: 'decks/+page.server.ts',
		handler: 'actions.create',
		method: 'POST',
		path: () => '/it/decks',
		form: {},
		expect: own
	},
	{
		file: 'decks/import/+page.server.ts',
		handler: 'load',
		path: () => '/it/decks/import',
		expect: own
	},
	...(['preview', 'create'].map((action) => ({
		file: 'decks/import/+page.server.ts',
		handler: `actions.${action}`,
		method: 'POST',
		path: () => '/it/decks/import',
		form: { name: 'Imported', format: '', text: '4 Lightning Bolt' },
		expect: own
	})) as Row[]),
	{
		file: 'deck/[id]/[[slug]]/+page.server.ts',
		handler: 'load',
		path: (c) => `/it/deck/${c.deckId}/secret`,
		params: (c) => ({ id: c.deckId, slug: 'secret' }),
		expect: ownedDeck
	},
	{
		file: 'deck/[id]/[[slug]]/+page.server.ts',
		handler: 'actions.copy',
		method: 'POST',
		path: (c) => `/it/deck/${c.deckId}/secret`,
		params: id,
		form: {},
		expect: { anon: 'login', owner: 'ok', other: 404 }
	},
	{
		file: 'deck/[id]/budget/+page.server.ts',
		handler: 'load',
		path: (c) => `/it/deck/${c.deckId}/budget`,
		params: id,
		expect: ownedDeck
	},
	{
		file: 'deck/[id]/prova/+page.server.ts',
		handler: 'load',
		path: (c) => `/it/deck/${c.deckId}/prova`,
		params: id,
		expect: ownedDeck
	},
	{
		file: 'deck/[id]/budget/+page.server.ts',
		handler: 'actions.save',
		method: 'POST',
		path: (c) => `/it/deck/${c.deckId}/budget`,
		params: id,
		// nothing chosen: refused, but only once the deck is found
		form: {},
		expect: { anon: 'login', owner: 400, other: 404 }
	},
	{
		// fase 12: only public decks have a preview; a private one is a 404 even for its owner
		file: 'deck/[id]/og.jpg/+server.ts',
		handler: 'GET',
		path: (c) => `/it/deck/${c.deckId}/og.jpg`,
		params: id,
		expect: { anon: 404, owner: 404, other: 404 }
	},
	{
		file: 'deck/[id]/edit/+page.server.ts',
		handler: 'load',
		path: (c) => `/it/deck/${c.deckId}/edit`,
		params: id,
		expect: { anon: 'login', owner: 'ok', other: 404 }
	},
	{
		file: 'deck/[id]/export/+server.ts',
		handler: 'GET',
		path: (c) => `/it/deck/${c.deckId}/export?format=plain`,
		params: id,
		expect: ownedDeck
	},
	{
		file: 'api/me/decks/+server.ts',
		handler: 'POST',
		path: () => '/api/me/decks',
		json: () => ({ name: 'Via API' }),
		expect: api
	},
	{
		file: 'api/me/decks/[id]/+server.ts',
		handler: 'PATCH',
		path: (c) => `/api/me/decks/${c.deckId}`,
		params: id,
		json: () => ({ name: 'Renamed' }),
		expect: ownedDeckApi
	},
	{
		file: 'api/me/decks/[id]/+server.ts',
		handler: 'DELETE',
		path: (c) => `/api/me/decks/${c.deckId}`,
		params: id,
		expect: ownedDeckApi
	},
	{
		file: 'api/me/decks/[id]/cards/+server.ts',
		handler: 'PUT',
		path: (c) => `/api/me/decks/${c.deckId}/cards`,
		params: id,
		json: (c) => ({ board: 'main', oracleId: c.oracleId, quantity: 2 }),
		expect: ownedDeckApi
	},
	{
		file: 'api/me/decks/[id]/cards/move/+server.ts',
		handler: 'POST',
		path: (c) => `/api/me/decks/${c.deckId}/cards/move`,
		params: id,
		json: (c) => ({ oracleId: c.oracleId, from: 'main', to: 'side' }),
		expect: ownedDeckApi
	},
	{
		file: 'api/me/decks/[id]/key/+server.ts',
		handler: 'PUT',
		path: (c) => `/api/me/decks/${c.deckId}/key`,
		params: id,
		json: (c) => ({ oracleId: c.oracleId, key: true }),
		expect: ownedDeckApi
	},
	{
		file: 'api/me/decks/[id]/import/+server.ts',
		handler: 'POST',
		path: (c) => `/api/me/decks/${c.deckId}/import`,
		params: id,
		json: () => ({ text: '1 Lightning Bolt' }),
		expect: ownedDeckApi
	},
	{
		file: 'api/me/decks/import/preview/+server.ts',
		handler: 'POST',
		path: () => '/api/me/decks/import/preview',
		json: () => ({ text: '1 Lightning Bolt' }),
		expect: api
	},
	{
		file: 'api/me/decks/recent/+server.ts',
		handler: 'GET',
		path: () => '/api/me/decks/recent',
		expect: api
	},
	// the collection is always one's own: another user only ever sees theirs (tappa B)
	{
		file: 'collection/+page.server.ts',
		handler: 'load',
		path: () => '/it/collection',
		expect: own
	},
	{
		file: 'collection/+page.server.ts',
		handler: 'actions.clear',
		method: 'POST',
		path: () => '/it/collection',
		form: { confirm: 'yes' },
		expect: own
	},
	// the alert centre (fase 10 §7.1): always one's own
	{
		file: 'notifications/+page.server.ts',
		handler: 'load',
		path: () => '/it/notifications',
		expect: own
	},
	// saved searches (fase 10 §9): everyone saves for themselves only
	{
		file: 'search/+page.server.ts',
		handler: 'load',
		path: () => '/it/search?q=t:elf',
		expect: { anon: 'ok', owner: 'ok', other: 'ok' }
	},
	{
		file: 'search/+page.server.ts',
		handler: 'actions.save',
		method: 'POST',
		path: () => '/it/search',
		form: { q: 't:elf', name: 'Elfi' },
		expect: own
	},
	// the wishlist is always one's own (fase 10 §8)
	{ file: 'wishlist/+page.server.ts', handler: 'load', path: () => '/it/wishlist', expect: own },
	...(['save', 'remove'].map((action) => ({
		file: 'wishlist/+page.server.ts',
		handler: `actions.${action}`,
		method: 'POST',
		path: () => '/it/wishlist',
		// a row of nobody: nothing changes, for anyone
		form: { id: '999999999', below: '', drop: '' },
		expect: own
	})) as Row[]),
	{
		file: 'collection/import/+page.server.ts',
		handler: 'load',
		path: () => '/it/collection/import',
		expect: own
	},
	...(['preview', 'import'].map((action) => ({
		file: 'collection/import/+page.server.ts',
		handler: `actions.${action}`,
		method: 'POST',
		path: () => '/it/collection/import',
		multipart: { file: '1 Lightning Bolt', mode: 'add' },
		expect: own
	})) as Row[]),
	{
		file: 'collection/export/+server.ts',
		handler: 'GET',
		path: () => '/it/collection/export?format=tapped',
		expect: own
	},
	{
		file: 'api/me/collection/+server.ts',
		handler: 'DELETE',
		path: () => '/api/me/collection',
		expect: api
	},
	// push devices (fase 10 §7.2): one's own
	{
		file: 'api/me/push/+server.ts',
		handler: 'PUT',
		path: () => '/api/me/push',
		json: () => ({
			endpoint: 'https://fcm.googleapis.com/fcm/send/perm',
			keys: { p256dh: 'p', auth: 'a' },
			locale: 'it'
		}),
		expect: api
	},
	{
		file: 'api/me/push/+server.ts',
		handler: 'DELETE',
		path: () => '/api/me/push?endpoint=https%3A%2F%2Fpush.example%2Fnobody',
		// a device of nobody: «not found» for everyone signed in
		expect: { anon: 401, owner: 404, other: 404 }
	},
	// the wishlist is always one's own (fase 10 §8)
	{
		file: 'api/me/wishlist/+server.ts',
		handler: 'PUT',
		path: () => '/api/me/wishlist',
		json: (c) => ({ oracleId: c.oracleId, printingId: null, foil: false, below: '', drop: '' }),
		expect: api
	},
	{
		file: 'api/me/wishlist/[id]/+server.ts',
		handler: 'DELETE',
		path: () => '/api/me/wishlist/999999999',
		params: () => ({ id: '999999999' }),
		// a row of nobody: «not found» for everyone signed in, never someone else's row
		expect: { anon: 401, owner: 404, other: 404 }
	},
	{
		file: 'api/me/collection/items/+server.ts',
		handler: 'PUT',
		path: () => '/api/me/collection/items',
		json: (c) => ({
			oracleId: c.oracleId,
			printingId: c.printingId,
			finish: 'nonfoil',
			lang: 'en',
			condition: 'NM',
			quantity: 1
		}),
		expect: api
	},
	{
		file: 'api/me/collection/import/+server.ts',
		handler: 'POST',
		path: () => '/api/me/collection/import',
		multipart: { file: '1 Lightning Bolt', confirm: '1' },
		expect: api
	},
	// the scan page explains itself to visitors without an account (fase 10 parte H §3)
	{
		file: 'scan/+page.server.ts',
		handler: 'load',
		path: () => '/it/scan',
		expect: { anon: 'ok', owner: 'ok', other: 'ok' }
	},
	// the card scan (fase 10 parte H): with an account only; off in this environment
	{
		file: 'api/me/scan/+server.ts',
		handler: 'POST',
		path: () => '/api/me/scan',
		multipart: { photo: 'not a photo' },
		expect: { anon: 401, owner: 503, other: 503 }
	},
	{
		file: 'api/me/scan/lookup/+server.ts',
		handler: 'GET',
		path: () => '/api/me/scan/lookup?name=lightning%20bolt&lang=en',
		expect: api
	},
	{
		file: 'api/me/scan/printings/+server.ts',
		handler: 'GET',
		path: (c) => `/api/me/scan/printings?oracleId=${c.oracleId}&lang=en`,
		expect: api
	},
	{
		file: 'api/me/scan/confirm/+server.ts',
		handler: 'POST',
		path: () => '/api/me/scan/confirm',
		json: (c) => ({
			target: 'collection',
			rows: [
				{
					oracleId: c.oracleId,
					printingId: c.printingId,
					finish: 'nonfoil',
					lang: 'en',
					condition: 'NM',
					quantity: 1
				}
			]
		}),
		expect: api
	}
];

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

async function user(name: string): Promise<SessionUser> {
	const r = await signIn(db, 'fake', { id: name, name }, null, 'Player');
	if (!('userId' in r)) throw new Error('no user');
	return { id: r.userId, displayName: name };
}

function cookies(): Cookies {
	const jar = new Map<string, string>();
	return {
		get: (n: string) => jar.get(n),
		set: (n: string, v: string) => void jar.set(n, v),
		delete: (n: string) => void jar.delete(n)
	} as unknown as Cookies;
}

async function call(row: Row, viewer: SessionUser | null, c: Ctx): Promise<Outcome> {
	const mod = await import(/* @vite-ignore */ join(ROUTES_DIR, row.file));
	const handler = row.handler.startsWith('actions.')
		? mod.actions[row.handler.slice('actions.'.length)]
		: mod[row.handler];
	const url = new URL(row.path(c), 'http://internal.test');
	const method = row.method ?? (['GET', 'load'].includes(row.handler) ? 'GET' : row.handler);
	let body: BodyInit | undefined;
	if (row.form) body = new URLSearchParams(row.form);
	else if (row.json) body = JSON.stringify(row.json(c));
	else if (row.multipart) {
		const form = new FormData();
		for (const [k, v] of Object.entries(row.multipart))
			form.set(k, k === 'file' ? new File([v], 'collection.csv') : v);
		body = form;
	}
	const headers = row.json ? { 'content-type': 'application/json' } : undefined;
	const request = new Request(url, method === 'GET' ? {} : { method, body, headers });
	const event = {
		url,
		params: row.params?.(c) ?? {},
		locals: { user: viewer, sessionId: null },
		cookies: cookies(),
		request,
		setHeaders: () => {}
	};
	try {
		const result = await handler(event);
		if (result instanceof Response) return result.ok ? 'ok' : result.status;
		if (isActionFailure(result)) return result.status;
		return 'ok';
	} catch (err) {
		if (isRedirect(err)) return /\/login\?next=/.test(err.location) ? 'login' : 'ok';
		if (isHttpError(err)) return err.status;
		throw err;
	}
}

describe('permissions of every account and deck route', () => {
	it('the table covers every route and handler, and nothing else', async () => {
		const found: string[] = [];
		for (const file of routeFiles()) {
			const mod = await import(/* @vite-ignore */ join(ROUTES_DIR, file));
			for (const name of ['load', 'GET', 'POST', 'PUT', 'PATCH', 'DELETE'])
				if (name in mod) found.push(`${file} ${name}`);
			for (const action of Object.keys(mod.actions ?? {})) found.push(`${file} actions.${action}`);
		}
		expect(TABLE.map((r) => `${r.file} ${r.handler}`).sort()).toEqual(found.sort());
	});

	it.each(TABLE.map((row) => [`${row.file} ${row.handler}`, row] as const))(
		'%s',
		async (_name, row) => {
			const got: Record<Who, Outcome> = { anon: 0, owner: 0, other: 0 };
			for (const who of ['anon', 'other', 'owner'] as const) {
				// fresh users and a fresh private deck for each caller: some calls delete or move things
				await seeded().ctx.sql`DELETE FROM users`;
				const owner = await user('alice');
				const other = await user('bob');
				const bolt = state.index!.cards.find((card) => card.name === 'Lightning Bolt')!;
				const deck = await createDeck(db, owner.id, { name: 'Secret' }, [
					{
						board: 'main',
						oracleId: bolt.oracleId,
						printingId: null,
						cardName: bolt.name,
						quantity: 4
					}
				]);
				if (deck === 'limit') throw new Error('limit');
				const viewer = who === 'anon' ? null : who === 'owner' ? owner : other;
				const printingId = bolt.printings.find((p) => p.finishes.includes('nonfoil'))!.id;
				got[who] = await call(row, viewer, {
					deckId: deck.id,
					oracleId: bolt.oracleId,
					printingId
				});
			}
			expect(got).toEqual(row.expect);
		}
	);
});
