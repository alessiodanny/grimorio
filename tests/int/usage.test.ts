import { describe, expect, it } from 'vitest';
import { usageNumbers, writeUsage } from '../../src/lib/server/usage/repo.ts';
import { withTestDb } from './setup';

describe('usage numbers', () => {
	it('batches add up; the page reads totals, days and sections with the recorded actions', async () => {
		await withTestDb(async ({ sql }) => {
			await writeUsage(sql, [
				{ date: '2026-11-12', metric: 'page:card', count: 3 },
				{ date: '2026-11-12', metric: 'search', count: 2 },
				{ date: '2026-11-01', metric: 'page:home', count: 5 },
				{ date: '2026-09-01', metric: 'page:home', count: 100 },
				{ date: '2026-11-12', metric: 'bots', count: 7 }
			]);
			// a second batch for the same day and metric adds up
			await writeUsage(sql, [{ date: '2026-11-12', metric: 'page:card', count: 1 }]);
			await sql`INSERT INTO users (display_name, created_at) VALUES ('Nuovo', '2026-11-12T09:00:00Z')`;
			await sql`INSERT INTO users (display_name, created_at) VALUES ('Vecchio', '2026-10-01T09:00:00Z')`;

			const n = await usageNumbers(sql, '2026-11-12', 30);
			expect(n.days).toHaveLength(30);
			expect(n.days.at(-1)).toBe('2026-11-12');
			expect(n.pages.at(-1)).toBe(4);
			expect(n.pages[n.days.indexOf('2026-11-01')]).toBe(5);
			expect(n.totals.pages).toEqual({ week: 4, month: 9 });
			expect(n.totals.search).toEqual({ week: 2, month: 2 });
			expect(n.totals.bots).toEqual({ week: 7, month: 7 });
			expect(n.totals.signups).toEqual({ week: 1, month: 1 });
			expect(n.totals.decks).toEqual({ week: 0, month: 0 });
			expect(n.sections).toEqual([
				{ section: 'home', week: 0, month: 5 },
				{ section: 'card', week: 4, month: 4 }
			]);
			expect((await usageNumbers(sql, '2026-11-12', 90)).pages).toHaveLength(90);
		});
	});
});
