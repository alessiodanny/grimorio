import { describe, expect, it } from 'vitest';
import { signIn } from '../../src/lib/server/auth/users.ts';
import { setItem } from '../../src/lib/server/collection/repo.ts';
import { saveSearch } from '../../src/lib/server/searches/repo.ts';
import type { Db } from '../../src/lib/server/db/client.ts';
import { createDeck } from '../../src/lib/server/deck/repo.ts';
import { homeShortcuts, pickRandomCard } from '../../src/lib/server/pages/home.ts';
import { useSeededDb } from './seed';

const seeded = useSeededDb();

describe('pickRandomCard', () => {
	it('never picks extras or cards whose displayed printing is hidden, and always has an image', () => {
		const { index } = seeded();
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

describe('homeShortcuts', () => {
	it('lists the last decks and the collection of the user only', async () => {
		const { ctx, index } = seeded();
		const db = ctx.db as Db;
		const r = await signIn(db, 'fake', { id: 'home-alice', name: 'Alice' }, null, 'Player');
		const other = await signIn(db, 'fake', { id: 'home-bob', name: 'Bob' }, null, 'Player');
		if (!('userId' in r) || !('userId' in other)) throw new Error('no user');
		try {
			expect(await homeShortcuts(db, index, r.userId)).toEqual({
				decks: [],
				collection: null,
				searches: []
			});
			for (const name of ['One', 'Two', 'Three', 'Four', 'Five'])
				await createDeck(db, r.userId, { name });
			await createDeck(db, other.userId, { name: 'Not hers' });
			const ring = index.cards.find((c) => c.name === 'Sol Ring')!;
			await setItem(db, r.userId, {
				oracleId: ring.oracleId,
				printingId: ring.printings[0].id,
				cardName: ring.name,
				finish: ring.printings[0].finishes[0],
				lang: 'en',
				condition: 'NM',
				quantity: 3
			});
			const shortcuts = await homeShortcuts(db, index, r.userId);
			expect(shortcuts.decks.map((d) => [d.name, d.slug])).toEqual([
				['Five', 'five'],
				['Four', 'four'],
				['Three', 'three'],
				['Two', 'two']
			]);
			expect(shortcuts.collection).toMatchObject({ copies: 3 });
			// fase 10 §9: the saved searches, with their new cards
			const saved = await saveSearch(
				db,
				r.userId,
				{ name: 'Draghi', query: 't:dragon' },
				'2026-11-01'
			);
			await saveSearch(db, other.userId, { name: 'Non sue', query: 't:elf' }, '2026-11-01');
			await ctx.sql`UPDATE saved_searches SET new_count = 3 WHERE name = 'Draghi'`;
			expect((await homeShortcuts(db, index, r.userId)).searches).toEqual([
				{
					id: (saved as { id: number }).id,
					name: 'Draghi',
					href: '/search?q=t%3Adragon',
					newCount: 3
				}
			]);
			// without the index (still loading) the copies are there, the value is not yet
			expect((await homeShortcuts(db, null, r.userId)).collection).toEqual({ copies: 3, cm: 0 });
		} finally {
			await ctx.sql`DELETE FROM users`;
		}
	});
});
