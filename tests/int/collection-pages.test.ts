import { readFileSync } from 'node:fs';
import { isRedirect } from '@sveltejs/kit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '../../src/lib/server/auth/session.ts';
import { signIn } from '../../src/lib/server/auth/users.ts';
import { listItems } from '../../src/lib/server/collection/repo.ts';
import type { Db } from '../../src/lib/server/db/client.ts';
import type { SearchIndex } from '../../src/lib/server/index/build.ts';
import { useSeededDb } from './seed';

const state = vi.hoisted(() => ({
	index: null as SearchIndex | null,
	db: null as unknown,
	sql: null as unknown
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
const collection = await import('../../src/routes/collection/+page.server.ts');
const importPage = await import('../../src/routes/collection/import/+page.server.ts');

const seeded = useSeededDb();
let db: Db;
beforeEach(() => {
	const s = seeded();
	state.index = s.index;
	state.db = db = s.ctx.db as Db;
	state.sql = s.ctx.sql;
});
afterEach(async () => {
	await seeded().ctx.sql`DELETE FROM users`;
});

async function user(id: string): Promise<SessionUser> {
	const r = await signIn(db, 'fake', { id, name: id }, null, 'Player');
	if (!('userId' in r)) throw new Error('no user');
	return { id: r.userId, displayName: id };
}

const fixture = (name: string) =>
	readFileSync(new URL(`../fixtures/collection/${name}`, import.meta.url), 'utf8');

function event(path: string, viewer: SessionUser | null, form?: FormData) {
	return {
		url: new URL(path, 'http://internal.test'),
		locals: { user: viewer, sessionId: null },
		setHeaders: () => {},
		request: new Request(
			new URL(path, 'http://internal.test'),
			form ? { method: 'POST', body: form } : {}
		)
	};
}

function fileForm(text: string, mode = 'add') {
	const form = new FormData();
	form.set('file', new File([text], 'c.csv'));
	form.set('mode', mode);
	return form;
}

async function outcome(run: () => unknown) {
	try {
		return { value: await run() };
	} catch (err) {
		if (isRedirect(err)) return { redirect: err.location };
		throw err;
	}
}

type Page = {
	totals: { copies: number; cards: number };
	total: number;
	rows: { name: string; finish: string; lang: string }[];
	error: unknown;
	warnings: unknown[];
	value: unknown;
};
const load = async (path: string, viewer: SessionUser) =>
	(await collection.load(event(path, viewer) as never)) as unknown as Page;

describe('/collection and its import', () => {
	it('needs a session', async () => {
		expect(await outcome(() => collection.load(event('/it/collection', null) as never))).toEqual({
			redirect: '/it/login?next=%2Fit%2Fcollection'
		});
	});

	it('previews a file, imports it, and shows it with totals and filters', async () => {
		const alice = await user('alice');
		const preview = await outcome(() =>
			importPage.actions.preview(
				event('/it/collection/import', alice, fileForm(fixture('manabox.csv'))) as never
			)
		);
		expect(preview.value).toMatchObject({
			outcome: { status: 'preview', preview: { format: 'manabox', copies: 8 } }
		});
		expect(await listItems(db, alice.id)).toEqual([]);
		const saved = await outcome(() =>
			importPage.actions.import(
				event('/it/collection/import', alice, fileForm(fixture('manabox.csv'))) as never
			)
		);
		expect(saved).toEqual({ redirect: '/it/collection?imported=8' });

		const all = await load('/it/collection', alice);
		expect(all.totals).toMatchObject({ copies: 8, cards: 3 });
		expect(all.total).toBe(4);
		expect((await load('/it/collection?q=t%3Acreature', alice)).rows.map((r) => r.name)).toEqual([
			'Delver of Secrets // Insectile Aberration'
		]);
		expect(
			(await load('/it/collection?q=s%3Atle', alice)).rows.map((r) => [r.name, r.finish, r.lang])
		).toEqual([['Lightning Bolt', 'foil', 'it']]);
		const broken = await load('/it/collection?q=t%3A%28', alice);
		expect(broken.error).not.toBeNull();
		expect(broken.rows).toEqual([]);
		// the filter never changes the totals
		expect(broken.totals.copies).toBe(8);
	});

	it('reports a file it cannot read, and an empty choice', async () => {
		const alice = await user('alice');
		const columns = await outcome(() =>
			importPage.actions.preview(
				event('/it/collection/import', alice, fileForm('Card,Owned\nSol Ring,2')) as never
			)
		);
		expect(columns.value).toMatchObject({ status: 400, data: { problem: 'columns' } });
		const none = await outcome(() =>
			importPage.actions.preview(event('/it/collection/import', alice, new FormData()) as never)
		);
		expect(none.value).toMatchObject({ status: 400, data: { problem: 'no-file' } });
	});

	it('empties the collection only with the confirmation', async () => {
		const alice = await user('alice');
		await importPage.actions
			.import(event('/it/collection/import', alice, fileForm(fixture('dragonshield.csv'))) as never)
			.catch(() => {});
		const refused = await outcome(() =>
			collection.actions.clear(event('/it/collection', alice, new FormData()) as never)
		);
		expect(refused.value).toMatchObject({ status: 400 });
		expect((await listItems(db, alice.id)).length).toBe(4);
		const form = new FormData();
		form.set('confirm', 'yes');
		expect(
			await outcome(() => collection.actions.clear(event('/it/collection', alice, form) as never))
		).toEqual({
			redirect: '/it/collection'
		});
		expect(await listItems(db, alice.id)).toEqual([]);
	});

	it('a failure of the value over time leaves the collection page working', async () => {
		const alice = await user('carla');
		await importPage.actions
			.import(event('/it/collection/import', alice, fileForm(fixture('manabox.csv'))) as never)
			.catch(() => {});
		// a new index (no cached dates) and a database that fails
		state.index = { ...state.index!, builtAt: new Date() };
		state.sql = (() => {
			throw new Error('database gone');
		}) as unknown;
		const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
		try {
			const page = await load('/it/collection', alice);
			expect(page.totals.copies).toBeGreaterThan(0);
			expect(page.value).toBeNull();
			expect(errors).toHaveBeenCalled();
		} finally {
			errors.mockRestore();
		}
	});

	it('shows each user only their own collection', async () => {
		const alice = await user('alice');
		const bob = await user('bob');
		await importPage.actions
			.import(event('/it/collection/import', alice, fileForm(fixture('manabox.csv'))) as never)
			.catch(() => {});
		expect((await load('/it/collection', bob)).totals.copies).toBe(0);
	});
});
