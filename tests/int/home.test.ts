import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runImport } from '../../src/lib/server/import/run-import.ts';
import { loadIndex } from '../../src/lib/server/index/build.ts';
import { pickRandomCard } from '../../src/lib/server/pages/home.ts';
import { createFakeSource } from '../fixtures/fake-source.ts';
import { withTestDb } from './setup';

let tmpDir: string;
beforeEach(async () => {
	tmpDir = await mkdtemp(join(tmpdir(), 'grimorio-home-test-'));
});
afterEach(async () => {
	await rm(tmpDir, { recursive: true, force: true });
});

describe('pickRandomCard', () => {
	it('never picks extras or cards whose displayed printing is hidden, and always has an image', async () => {
		await withTestDb(async (ctx) => {
			const result = await runImport({
				db: ctx.db,
				sql: ctx.sql,
				source: createFakeSource(),
				tmpDir,
				today: '2026-10-26',
				retryBaseMs: 1
			});
			expect(result.status).toBe('succeeded');
			const index = await loadIndex(ctx.db);
			const unfit = index.cards.filter(
				(c) => c.isExtra || c.printings[c.preferred]?.hidden || !c.printings[c.preferred]?.image
			);
			expect(unfit.length).toBeGreaterThan(0);

			// every index position, one after the other: each pick is a valid card, and the unfit ones are skipped
			const seen = new Set<string>();
			for (let i = 0; i < index.cards.length; i++) {
				const card = pickRandomCard(index, () => (i + 0.5) / index.cards.length)!;
				expect(card.image.normal).toMatch(/^https?:\/\//);
				seen.add(card.name);
				expect(unfit.map((c) => c.name)).not.toContain(card.name);
			}
			expect(seen.size).toBeGreaterThan(index.cards.length - unfit.length - 1);

			// a real draw varies
			const draws = new Set(Array.from({ length: 30 }, () => pickRandomCard(index)!.name));
			expect(draws.size).toBeGreaterThan(1);

			// when nothing qualifies there is no card
			expect(pickRandomCard({ ...index, cards: unfit })).toBeNull();
			expect(pickRandomCard({ ...index, cards: [] })).toBeNull();
		});
	});
});
