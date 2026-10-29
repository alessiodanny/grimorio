import { describe, expect, it } from 'vitest';
import { ensureMonthPartitions } from '../../src/lib/server/import/partitions.ts';
import { getPriceHistory } from '../../src/lib/server/pages/price-history.ts';
import { useSeededDb } from './seed';

const seeded = useSeededDb();

describe('getPriceHistory', () => {
	it('Cardmarket trend and CardTrader minimum as steps, up to the date of the latest prices', async () => {
		const { ctx, index } = seeded();
		const printing = index.cards.find((c) => c.name === 'Counterspell')!.printings[0];
		const other = index.cards.find((c) => c.name === 'Brainstorm')!.printings[0];
		for (const month of ['2026-09-01', '2026-10-01'])
			for (const table of ['cardmarket_price_history', 'cardtrader_price_history'] as const)
				await ensureMonthPartitions(ctx.sql, month, table);

		await ctx.sql`
			INSERT INTO cardmarket_price_history (id_product, low, trend, avg30, low_foil, trend_foil, avg30_foil, date)
			VALUES
				(990001, 10, 100, 100, NULL, NULL, NULL, '2026-09-20'),
				(990001, 12, 100, 101, NULL, 500, NULL, '2026-10-01'),
				(990001, 12, 0, 101, NULL, 500, NULL, '2026-10-05'),
				(990001, 12, 130, 101, NULL, 500, NULL, '2026-10-10'),
				(990002, 1, 1, 1, NULL, NULL, NULL, '2026-10-10')`;
		await ctx.sql`
			INSERT INTO cardmarket_prices_current (id_product, low, trend, avg30, date)
			VALUES (990001, 12, 130, 101, '2026-10-29')`;
		await ctx.sql`
			INSERT INTO cardtrader_price_history (printing_id, foil, min, min_zero, count, blueprint_id, date)
			VALUES
				(${printing.id}, false, 90, NULL, 3, 1, '2026-10-01'),
				(${printing.id}, false, 95, NULL, 3, 1, '2026-10-15'),
				(${other.id}, false, 1, NULL, 1, 2, '2026-10-15')`;

		const history = await getPriceHistory(ctx.db, { id: printing.id, cardmarketId: 990001 });
		expect(history).toEqual({
			to: '2026-10-29',
			from: '2026-09-20',
			cardmarket: {
				// only changes of the trend; a zero trend is no sales
				normal: [
					{ date: '2026-09-20', value: 100 },
					{ date: '2026-10-05', value: null },
					{ date: '2026-10-10', value: 130 }
				],
				foil: [
					{ date: '2026-09-20', value: null },
					{ date: '2026-10-01', value: 500 }
				]
			},
			cardtrader: {
				normal: [
					{ date: '2026-10-01', value: 90 },
					{ date: '2026-10-15', value: 95 }
				],
				foil: []
			}
		});
	});

	it('nothing for a printing without history', async () => {
		const { ctx } = seeded();
		expect(
			await getPriceHistory(ctx.db, {
				id: '00000000-0000-0000-0000-000000000000',
				cardmarketId: null
			})
		).toEqual({
			to: null,
			from: null,
			cardmarket: { normal: [], foil: [] },
			cardtrader: { normal: [], foil: [] }
		});
	});
});
