import { describe, expect, it } from 'vitest';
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

describe('natural-language tables', () => {
	it('nl_requests logs every translation, with no column for the visitor', async () => {
		await withTestDb(async (ctx) => {
			expect(await columnsOf(ctx, 'nl_requests')).toEqual([
				'id bigint',
				'created_at timestamp with time zone',
				'text text',
				'locale text',
				'status text',
				'query text',
				'cached boolean',
				'model text',
				'prompt_version text',
				'attempts smallint',
				'input_tokens integer',
				'cache_read_tokens integer',
				'cache_write_tokens integer',
				'output_tokens integer',
				'cost_usd numeric',
				'latency_ms integer',
				'result_count integer'
			]);
			const indexes = await ctx.sql<{ indexdef: string }[]>`
				SELECT indexdef FROM pg_indexes WHERE tablename = 'nl_requests'`;
			expect(indexes.some((i) => /\(created_at\)/.test(i.indexdef))).toBe(true);
		});
	});

	it('nl_cache is keyed by phrase, locale, model and prompt version', async () => {
		await withTestDb(async (ctx) => {
			expect(await columnsOf(ctx, 'nl_cache')).toEqual([
				'normalized_text text',
				'locale text',
				'model text',
				'prompt_version text',
				'status text',
				'query text',
				'explanation text',
				'created_at timestamp with time zone',
				'hits integer'
			]);
			expect(await primaryKeyOf(ctx, 'nl_cache')).toEqual([
				'normalized_text',
				'locale',
				'model',
				'prompt_version'
			]);
		});
	});
});
