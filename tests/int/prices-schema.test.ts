import { describe, expect, it } from 'vitest';
import { ensureMonthPartitions } from '../../src/lib/server/import/partitions.ts';
import { withTestDb, type TestDbContext } from './setup';

const columnsOf = async (ctx: TestDbContext, table: string) =>
	(
		await ctx.sql<{ column_name: string; data_type: string }[]>`
			SELECT column_name, data_type FROM information_schema.columns
			WHERE table_schema = 'public' AND table_name = ${table} ORDER BY ordinal_position`
	).map((c) => `${c.column_name} ${c.data_type}`);

const primaryKeyOf = async (ctx: TestDbContext, table: string) =>
	(
		await ctx.sql<{ column_name: string }[]>`
			SELECT a.attname AS column_name
			FROM pg_index i
			JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
			WHERE i.indrelid = ${table}::regclass AND i.indisprimary
			ORDER BY array_position(i.indkey, a.attnum)`
	).map((c) => c.column_name);

const partitionsOf = async (ctx: TestDbContext, table: string) =>
	(
		await ctx.sql<{ relname: string }[]>`
			SELECT c.relname FROM pg_inherits i JOIN pg_class c ON c.oid = i.inhrelid
			WHERE i.inhparent = ${table}::regclass ORDER BY 1`
	).map((r) => r.relname);

describe('price tables', () => {
	it('current prices: Cardmarket by product, CardTrader by printing and foil, in integer cents', async () => {
		await withTestDb(async (ctx) => {
			expect(await columnsOf(ctx, 'cardmarket_prices_current')).toEqual([
				'id_product integer',
				'low integer',
				'trend integer',
				'avg30 integer',
				'low_foil integer',
				'trend_foil integer',
				'avg30_foil integer',
				'date date'
			]);
			expect(await primaryKeyOf(ctx, 'cardmarket_prices_current')).toEqual(['id_product']);

			expect(await columnsOf(ctx, 'cardtrader_prices_current')).toEqual([
				'printing_id uuid',
				'foil boolean',
				'min integer',
				'min_zero integer',
				'count smallint',
				'blueprint_id integer',
				'date date'
			]);
			expect(await primaryKeyOf(ctx, 'cardtrader_prices_current')).toEqual(['printing_id', 'foil']);

			expect(await columnsOf(ctx, 'cardtrader_blueprints')).toEqual([
				'id integer',
				'expansion_id integer',
				'scryfall_id uuid',
				'name text',
				'version text',
				'card_market_ids ARRAY'
			]);
		});
	});

	it('history tables have the current columns, a date in the key and monthly partitions', async () => {
		await withTestDb(async (ctx) => {
			expect(await columnsOf(ctx, 'cardmarket_price_history')).toEqual(
				await columnsOf(ctx, 'cardmarket_prices_current')
			);
			expect(await primaryKeyOf(ctx, 'cardmarket_price_history')).toEqual(['id_product', 'date']);
			expect(await columnsOf(ctx, 'cardtrader_price_history')).toEqual(
				await columnsOf(ctx, 'cardtrader_prices_current')
			);
			expect(await primaryKeyOf(ctx, 'cardtrader_price_history')).toEqual([
				'printing_id',
				'foil',
				'date'
			]);

			await ensureMonthPartitions(ctx.sql, '2026-12-15', 'cardtrader_price_history');
			await ensureMonthPartitions(ctx.sql, '2026-12-15', 'cardtrader_price_history');
			expect(await partitionsOf(ctx, 'cardtrader_price_history')).toEqual([
				'cardtrader_price_history_y2026m12',
				'cardtrader_price_history_y2027m01'
			]);
			// the other partitioned tables are left alone
			expect(await partitionsOf(ctx, 'price_snapshots')).toEqual([]);
		});
	});

	it('existing and new import runs are of kind scryfall unless told otherwise', async () => {
		await withTestDb(async (ctx) => {
			await ctx.sql`INSERT INTO import_runs (status) VALUES ('succeeded')`;
			await ctx.sql`INSERT INTO import_runs (status, kind) VALUES ('succeeded', 'cardtrader')`;
			const kinds = await ctx.sql<{ kind: string }[]>`SELECT kind FROM import_runs ORDER BY id`;
			expect(kinds.map((r) => r.kind)).toEqual(['scryfall', 'cardtrader']);
		});
	});
});
