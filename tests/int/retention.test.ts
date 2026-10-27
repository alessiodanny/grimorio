import { describe, expect, it } from 'vitest';
import { ensureMonthPartitions } from '../../src/lib/server/import/partitions.ts';
import { compactHistory } from '../../src/lib/server/prices/retention.ts';
import { withTestDb, type TestDbContext } from './setup';

const TODAY = '2026-10-27';
const P1 = '00000000-0000-4000-8000-000000000001';

/** Every month from 2025-08 to 2026-11, so any date in the tests has a partition. */
async function partitions(ctx: TestDbContext) {
	for (let m = 0; m < 16; m += 2) {
		const date = new Date(Date.UTC(2025, 7 + m, 1)).toISOString().slice(0, 10);
		for (const table of [
			'price_snapshots',
			'cardmarket_price_history',
			'cardtrader_price_history'
		] as const) {
			await ensureMonthPartitions(ctx.sql, date, table);
		}
	}
}

const dates = (rows: { date: string }[]) => rows.map((r) => r.date);

describe('compactHistory', () => {
	it('keeps the last change of each week past 12 months, everything newer', async () => {
		await withTestDb(async (ctx) => {
			await partitions(ctx);
			// 2025-09-01 is a Monday: one ISO week is 09-01..09-07
			const old = ['2025-09-01', '2025-09-03', '2025-09-05', '2025-09-08', '2025-09-09'];
			const recent = ['2026-10-26', '2026-10-27'];
			for (const [i, date] of [...old, ...recent].entries()) {
				await ctx.sql`INSERT INTO cardmarket_price_history (id_product, low, date)
					VALUES (1, ${i}, ${date}), (2, ${i}, ${date})`;
				await ctx.sql`INSERT INTO cardtrader_price_history (printing_id, foil, min, count, blueprint_id, date)
					VALUES (${P1}, false, ${i}, 1, 10, ${date})`;
			}

			const result = await compactHistory(ctx.sql, TODAY);

			const kept = await ctx.sql<{ date: string }[]>`
				SELECT date::text FROM cardmarket_price_history WHERE id_product = 1 ORDER BY date`;
			expect(dates(kept)).toEqual(['2025-09-05', '2025-09-09', ...recent]);
			const keptCt = await ctx.sql<{ date: string }[]>`
				SELECT date::text FROM cardtrader_price_history ORDER BY date`;
			expect(dates(keptCt)).toEqual(['2025-09-05', '2025-09-09', ...recent]);
			expect(result.deleted).toEqual({
				price_snapshots: 0,
				cardmarket_price_history: 6,
				cardtrader_price_history: 3
			});

			// running again deletes nothing more
			expect((await compactHistory(ctx.sql, TODAY)).deleted.cardmarket_price_history).toBe(0);
		});
	});

	it('keeps only the Mondays of Scryfall snapshots older than 12 months', async () => {
		await withTestDb(async (ctx) => {
			await partitions(ctx);
			for (const date of ['2025-09-01', '2025-09-02', '2025-09-08', '2026-10-26', '2026-10-27']) {
				await ctx.sql`INSERT INTO price_snapshots (printing_id, date, eur) VALUES (${P1}, ${date}, 1)`;
			}
			await compactHistory(ctx.sql, TODAY);
			const kept = await ctx.sql<{ date: string }[]>`
				SELECT date::text FROM price_snapshots ORDER BY date`;
			expect(dates(kept)).toEqual(['2025-09-01', '2025-09-08', '2026-10-26', '2026-10-27']);
		});
	});

	it('leaves the last 12 months alone', async () => {
		await withTestDb(async (ctx) => {
			await partitions(ctx);
			for (const date of ['2025-10-28', '2025-10-29', '2025-10-30']) {
				await ctx.sql`INSERT INTO cardmarket_price_history (id_product, low, date) VALUES (1, 1, ${date})`;
			}
			await compactHistory(ctx.sql, TODAY);
			expect((await ctx.sql`SELECT count(*)::int AS n FROM cardmarket_price_history`)[0].n).toBe(3);
		});
	});
});
