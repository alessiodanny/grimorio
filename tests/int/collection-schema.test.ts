import { describe, expect, it } from 'vitest';
import { withTestDb, type TestDbContext } from './setup';

const columnsOf = async (ctx: TestDbContext) =>
	(
		await ctx.sql<{ column_name: string; data_type: string }[]>`
			SELECT column_name, data_type FROM information_schema.columns
			WHERE table_schema = 'public' AND table_name = 'collection_items' ORDER BY ordinal_position`
	).map((c) => `${c.column_name} ${c.data_type}`);

async function user(ctx: TestDbContext, name: string) {
	const [{ id }] = await ctx.sql<
		{ id: string }[]
	>`INSERT INTO users (display_name) VALUES (${name}) RETURNING id`;
	return id;
}

const PRINTING = '11111111-1111-4111-8111-111111111111';
const ORACLE = '22222222-2222-4222-8222-222222222222';

function insert(ctx: TestDbContext, userId: string, over: Record<string, unknown> = {}) {
	const row = { finish: 'nonfoil', lang: 'en', condition: 'NM', quantity: 1, ...over };
	return ctx.sql`
		INSERT INTO collection_items (user_id, printing_id, oracle_id, card_name, finish, lang, condition, quantity)
		VALUES (${userId}, ${PRINTING}, ${ORACLE}, 'Sol Ring', ${row.finish as string}, ${row.lang as string},
			${row.condition as string}, ${row.quantity as number})`;
}

const rejects = (query: Promise<unknown>) =>
	expect(query).rejects.toThrow(/violates check constraint|duplicate key/);

describe('collection_items', () => {
	it('has the columns of the spec', async () => {
		await withTestDb(async (ctx) => {
			expect(await columnsOf(ctx)).toEqual([
				'id bigint',
				'user_id uuid',
				'printing_id uuid',
				'oracle_id uuid',
				'card_name text',
				'finish text',
				'lang text',
				'condition text',
				'quantity integer',
				'added_at timestamp with time zone',
				'updated_at timestamp with time zone'
			]);
		});
	});

	it('keeps one row per printing, finish, language and condition of a user', async () => {
		await withTestDb(async (ctx) => {
			const alice = await user(ctx, 'Alice');
			const bob = await user(ctx, 'Bob');
			await insert(ctx, alice);
			await rejects(insert(ctx, alice));
			await insert(ctx, alice, { finish: 'foil' });
			await insert(ctx, alice, { lang: 'it' });
			await insert(ctx, alice, { condition: 'SP' });
			await insert(ctx, bob);
		});
	});

	it('rejects values outside the spec', async () => {
		await withTestDb(async (ctx) => {
			const alice = await user(ctx, 'Alice');
			await rejects(insert(ctx, alice, { finish: 'shiny' }));
			await rejects(insert(ctx, alice, { condition: 'LP' }));
			await rejects(insert(ctx, alice, { lang: 'English' }));
			await rejects(insert(ctx, alice, { lang: 'EN' }));
			await rejects(insert(ctx, alice, { quantity: 0 }));
			await rejects(insert(ctx, alice, { quantity: 10000 }));
			await insert(ctx, alice, { lang: 'zhs', quantity: 9999 });
		});
	});

	it('goes with its user, and survives the card tables being emptied', async () => {
		await withTestDb(async (ctx) => {
			const alice = await user(ctx, 'Alice');
			const bob = await user(ctx, 'Bob');
			await insert(ctx, alice);
			await insert(ctx, bob);
			await ctx.sql`DELETE FROM printings`;
			await ctx.sql`DELETE FROM oracle_cards`;
			await ctx.sql`DELETE FROM users WHERE id = ${alice}`;
			const rows = await ctx.sql<{ user_id: string }[]>`SELECT user_id FROM collection_items`;
			expect(rows.map((r) => r.user_id)).toEqual([bob]);
		});
	});
});
