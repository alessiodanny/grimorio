import { describe, expect, it, vi } from 'vitest';
import { DeckEditor, type EditorError, type EditorRow } from '#lib/ui/deck-editor.svelte.ts';
import { card } from '../deck/helpers.ts';

const bolt = card('Lightning Bolt', { types: ['instant'], identity: 'R', priceCm: 1 });
const goyf = card('Tarmogoyf', { identity: 'G', priceCm: 10 });

const row = (c: typeof bolt, quantity: number, board: EditorRow['board'] = 'main'): EditorRow => ({
	board,
	quantity,
	oracleId: c.oracleId,
	printingId: null,
	cardName: c.name,
	card: c
});

/** A fake API: answers in order, records the requests; each answer can wait for `release`. */
function api(answers: Array<{ status: number; body: unknown } | 'network'>) {
	const calls: Array<{ url: string; method: string; body: unknown }> = [];
	let releases: Array<() => void> = [];
	const fetch = vi.fn(async (url: string, init: RequestInit) => {
		calls.push({ url, method: init.method!, body: JSON.parse(String(init.body)) });
		const answer = answers.shift() ?? { status: 200, body: {} };
		await new Promise<void>((r) => releases.push(r));
		if (answer === 'network') throw new TypeError('offline');
		return new Response(JSON.stringify(answer.body), { status: answer.status });
	});
	/** Lets every queued request reach the fake API and answers it, until nothing is left. */
	const releaseAll = async () => {
		for (let idle = 0; idle < 5;) {
			await new Promise((r) => setTimeout(r, 0));
			if (!releases.length) {
				idle++;
				continue;
			}
			idle = 0;
			const now = releases;
			releases = [];
			now.forEach((r) => r());
		}
	};
	/** Answers only the requests already at the fake API, and lets the editor take the answers. */
	const releaseNow = async () => {
		await new Promise((r) => setTimeout(r, 0));
		const now = releases;
		releases = [];
		now.forEach((r) => r());
		await new Promise((r) => setTimeout(r, 0));
	};
	return { fetch: fetch as unknown as typeof globalThis.fetch, calls, releaseAll, releaseNow };
}

function editor(rows: EditorRow[], fake: ReturnType<typeof api>) {
	const errors: EditorError[] = [];
	const e = new DeckEditor(
		{ fields: { name: 'Burn', format: 'modern', description: '', visibility: 'private' }, rows },
		{ base: '/api/me/decks/abc', fetch: fake.fetch, onerror: (err) => errors.push(err) }
	);
	return { e, errors };
}

const serverRow = (c: typeof bolt, quantity: number, board = 'main') => ({
	status: 200,
	body: {
		row: { board, oracleId: c.oracleId, printingId: null, cardName: c.name, quantity, card: c }
	}
});

describe('DeckEditor', () => {
	it('changes copies at once and keeps them when saved', async () => {
		const fake = api([serverRow(bolt, 3)]);
		const { e, errors } = editor([row(bolt, 4)], fake);
		const done = e.setQuantity('main', bolt.oracleId, 3);
		expect(e.row('main', bolt.oracleId)?.quantity).toBe(3);
		expect(e.stats.counts.main).toBe(3);
		await fake.releaseAll();
		await done;
		expect(fake.calls).toEqual([
			{
				url: '/api/me/decks/abc/cards',
				method: 'PUT',
				body: { board: 'main', oracleId: bolt.oracleId, printingId: null, quantity: 3 }
			}
		]);
		expect(errors).toEqual([]);
		expect(e.saving).toBe(0);
	});

	it('goes back and reports when saving fails', async () => {
		const fake = api([
			{ status: 422, body: { error: { code: 'limit' } } },
			'network',
			{ status: 400, body: { error: { code: 'invalid' } } }
		]);
		const { e, errors } = editor([row(bolt, 4)], fake);
		const a = e.setQuantity('main', bolt.oracleId, 0);
		expect(e.rows).toHaveLength(0);
		await fake.releaseAll();
		await a;
		expect(e.row('main', bolt.oracleId)?.quantity).toBe(4);
		const b = e.add({ oracleId: goyf.oracleId, name: goyf.name });
		expect(e.row('main', goyf.oracleId)).toMatchObject({ pending: true, card: null });
		await fake.releaseAll();
		await b;
		expect(e.row('main', goyf.oracleId)).toBeUndefined();
		// a row changed in place comes back too
		const c = e.setQuantity('main', bolt.oracleId, 2);
		expect(e.row('main', bolt.oracleId)?.quantity).toBe(2);
		await fake.releaseAll();
		await c;
		expect(e.row('main', bolt.oracleId)?.quantity).toBe(4);
		expect(errors).toEqual(['limit', 'network', 'invalid']);
	});

	it('adds new cards as pending, then with the facts from the server', async () => {
		const fake = api([{ status: 200, body: { ...serverRow(goyf, 1).body, owned: 2 } }]);
		const { e } = editor([row(bolt, 4)], fake);
		const done = e.add({ oracleId: goyf.oracleId, name: goyf.name }, 'main');
		expect(e.stats.counts.main).toBe(4); // pending rows wait for their facts
		await fake.releaseAll();
		await done;
		expect(e.row('main', goyf.oracleId)).toMatchObject({
			quantity: 1,
			card: { name: 'Tarmogoyf' }
		});
		expect(e.row('main', goyf.oracleId)?.pending).toBeUndefined();
		expect(e.stats.counts.main).toBe(5);
		expect(fake.calls[0].body).toMatchObject({ add: true, quantity: 1 });
		// the copies owned of the card just added come with the answer
		expect(e.owned[goyf.oracleId]).toBe(2);
		expect(e.missing.rows.map((r) => r.name)).toEqual(['Lightning Bolt']);
	});

	it('sends the changes of one card in click order', async () => {
		const fake = api([serverRow(bolt, 3), serverRow(bolt, 2)]);
		const { e } = editor([row(bolt, 4)], fake);
		const first = e.setQuantity('main', bolt.oracleId, 3);
		const second = e.setQuantity('main', bolt.oracleId, 2);
		// both count as unsaved from the click, the queued one too
		expect(e.saving).toBe(2);
		await Promise.resolve();
		expect(fake.calls).toHaveLength(1); // the second waits for the first
		await fake.releaseAll();
		await Promise.all([first, second]);
		expect(fake.calls.map((c) => (c.body as { quantity: number }).quantity)).toEqual([3, 2]);
		expect(e.saving).toBe(0);
		expect(e.row('main', bolt.oracleId)?.quantity).toBe(2);
	});

	it('an answer does not undo the clicks still waiting their turn', async () => {
		const fake = api([
			serverRow(bolt, 1),
			serverRow(bolt, 2),
			serverRow(bolt, 3),
			serverRow(bolt, 4)
		]);
		const { e } = editor([], fake);
		// like the "+" of the page: one copy more than the row shows
		const more = () =>
			e.setQuantity('main', bolt.oracleId, e.row('main', bolt.oracleId)!.quantity + 1);
		const done = [e.add({ oracleId: bolt.oracleId, name: bolt.name }), more(), more()];
		expect(e.row('main', bolt.oracleId)?.quantity).toBe(3);
		// the server says 1 copy: the two clicks after the first are still on their way
		await fake.releaseNow();
		expect(e.row('main', bolt.oracleId)).toMatchObject({ quantity: 3, card: { name: bolt.name } });
		expect(e.stats.counts.main).toBe(3);
		done.push(more());
		await fake.releaseAll();
		await Promise.all(done);
		expect(fake.calls.map((c) => (c.body as { quantity: number }).quantity)).toEqual([1, 2, 3, 4]);
		expect(e.rows).toHaveLength(1);
		expect(e.row('main', bolt.oracleId)?.quantity).toBe(4);
	});

	it('a card added and moved at once gets its facts in the new board', async () => {
		const fake = api([serverRow(goyf, 1), { status: 200, body: { ok: true } }]);
		const { e } = editor([], fake);
		const added = e.add({ oracleId: goyf.oracleId, name: goyf.name });
		const moved = e.move(goyf.oracleId, 'main', 'side');
		await fake.releaseAll();
		await Promise.all([added, moved]);
		expect(e.rows.map((r) => `${r.board} ${r.quantity} ${r.card?.name}`)).toEqual([
			'side 1 Tarmogoyf'
		]);
		expect(e.stats.counts.side).toBe(1);
	});

	it('moves cards between boards, merging copies', async () => {
		const fake = api([{ status: 200, body: { ok: true } }]);
		const { e } = editor([row(bolt, 3), row(bolt, 1, 'side')], fake);
		const done = e.move(bolt.oracleId, 'side', 'main');
		expect(e.rows.map((r) => `${r.board} ${r.quantity}`)).toEqual(['main 4']);
		await fake.releaseAll();
		await done;
		expect(fake.calls[0]).toMatchObject({
			url: '/api/me/decks/abc/cards/move',
			body: { from: 'side', to: 'main' }
		});
	});

	it('recomputes legality when the format changes, and restores fields on failure', async () => {
		const fake = api([{ status: 400, body: { error: { code: 'invalid' } } }]);
		const { e, errors } = editor([row(bolt, 4)], fake);
		expect(e.legality.problems.map((p) => p.code)).toEqual(['main-size']);
		const saved = e.saveFields({ format: 'commander' });
		expect(e.legality.problems.map((p) => p.code)).toContain('commander-count');
		await fake.releaseAll();
		expect(await saved).toBe(false);
		expect(e.fields.format).toBe('modern');
		expect(errors).toEqual(['invalid']);
	});
});

describe('DeckEditor key cards (fase 10 §6.3)', () => {
	it('puts a star at once and keeps it when saved', async () => {
		const fake = api([{ status: 200, body: { oracleId: bolt.oracleId, key: true } }]);
		const { e, errors } = editor([row(bolt, 4)], fake);
		const done = e.setKey(bolt.oracleId, true);
		expect(e.row('main', bolt.oracleId)?.isKey).toBe(true);
		await fake.releaseAll();
		await done;
		expect(fake.calls).toEqual([
			{ url: '/api/me/decks/abc/key', method: 'PUT', body: { oracleId: bolt.oracleId, key: true } }
		]);
		expect(e.row('main', bolt.oracleId)?.isKey).toBe(true);
		expect(errors).toEqual([]);
	});

	it('a refused sixth star goes back and says why', async () => {
		const fake = api([{ status: 422, body: { error: { code: 'limit' } } }]);
		const { e, errors } = editor([row(bolt, 4)], fake);
		const done = e.setKey(bolt.oracleId, true);
		await fake.releaseAll();
		await done;
		expect(e.row('main', bolt.oracleId)?.isKey).toBeFalsy();
		expect(errors).toEqual(['limit']);
	});

	it('a change of copies keeps the star the server reports; leaving the main deck drops it', async () => {
		const starred = { ...row(bolt, 4), isKey: true };
		const answer = serverRow(bolt, 3);
		(answer.body.row as Record<string, unknown>).isKey = true;
		const fake = api([answer, { status: 200, body: { ok: true } }]);
		const { e } = editor([starred], fake);
		const done = e.setQuantity('main', bolt.oracleId, 3);
		await fake.releaseAll();
		await done;
		expect(e.row('main', bolt.oracleId)?.isKey).toBe(true);
		const moved = e.move(bolt.oracleId, 'main', 'side');
		await fake.releaseAll();
		await moved;
		expect(e.row('side', bolt.oracleId)?.isKey).toBe(false);
	});
});
