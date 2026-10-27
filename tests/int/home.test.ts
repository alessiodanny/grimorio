import { describe, expect, it } from 'vitest';
import { pickRandomCard } from '../../src/lib/server/pages/home.ts';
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
