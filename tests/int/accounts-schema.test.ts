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

/** Un utente con un provider, una sessione e un deck con una carta. */
async function seedUser(ctx: TestDbContext, name = 'Jace', deckId = 'abcdefghij') {
	const [{ id }] = await ctx.sql<{ id: string }[]>`
		INSERT INTO users (display_name) VALUES (${name}) RETURNING id`;
	await ctx.sql`INSERT INTO accounts (provider, provider_user_id, user_id) VALUES ('fake', ${name}, ${id})`;
	await ctx.sql`INSERT INTO sessions (id, user_id, expires_at) VALUES (${'h-' + name}, ${id}, now() + interval '1 day')`;
	await ctx.sql`INSERT INTO decks (id, user_id, name) VALUES (${deckId}, ${id}, 'Mono red')`;
	await ctx.sql`
		INSERT INTO deck_cards (deck_id, board, oracle_id, card_name, quantity)
		VALUES (${deckId}, 'main', gen_random_uuid(), 'Lightning Bolt', 4)`;
	return id;
}

const rejects = (ctx: TestDbContext, query: Promise<unknown>) =>
	expect(query).rejects.toThrow(/violates check constraint|duplicate key|violates unique/);

describe('account and deck tables', () => {
	it('have the columns of the spec, with no email, IP or user agent', async () => {
		await withTestDb(async (ctx) => {
			expect(await columnsOf(ctx, 'users')).toEqual([
				'id uuid',
				'display_name text',
				'created_at timestamp with time zone',
				'updated_at timestamp with time zone',
				'alerts_wishlist boolean',
				'alerts_searches boolean',
				'last_push_on date'
			]);
			expect(await columnsOf(ctx, 'accounts')).toEqual([
				'provider text',
				'provider_user_id text',
				'user_id uuid',
				'created_at timestamp with time zone'
			]);
			expect(await columnsOf(ctx, 'sessions')).toEqual([
				'id text',
				'user_id uuid',
				'expires_at timestamp with time zone',
				'created_at timestamp with time zone'
			]);
			expect(await columnsOf(ctx, 'decks')).toEqual([
				'id text',
				'user_id uuid',
				'name text',
				'format text',
				'description text',
				'visibility text',
				'cover_oracle_id uuid',
				'created_at timestamp with time zone',
				'updated_at timestamp with time zone',
				// fase 12, added at the end
				'tags ARRAY'
			]);
			expect(await columnsOf(ctx, 'deck_cards')).toEqual([
				'deck_id text',
				'board text',
				'oracle_id uuid',
				'printing_id uuid',
				'card_name text',
				'quantity smallint',
				'added_at timestamp with time zone',
				'is_key boolean'
			]);
			expect(await primaryKeyOf(ctx, 'accounts')).toEqual(['provider', 'provider_user_id']);
			expect(await primaryKeyOf(ctx, 'deck_cards')).toEqual(['deck_id', 'board', 'oracle_id']);
		});
	});

	it('link at most one account per provider to a user', async () => {
		await withTestDb(async (ctx) => {
			const id = await seedUser(ctx);
			await rejects(
				ctx,
				ctx.sql`INSERT INTO accounts (provider, provider_user_id, user_id) VALUES ('fake', 'other', ${id})`
			);
			await ctx.sql`INSERT INTO accounts (provider, provider_user_id, user_id) VALUES ('google', '123', ${id})`;
		});
	});

	it('reject values outside the spec', async () => {
		await withTestDb(async (ctx) => {
			const id = await seedUser(ctx);
			await rejects(ctx, ctx.sql`INSERT INTO users (display_name) VALUES ('')`);
			await rejects(ctx, ctx.sql`INSERT INTO users (display_name) VALUES (${'x'.repeat(41)})`);
			await rejects(
				ctx,
				ctx.sql`INSERT INTO decks (id, user_id, name) VALUES ('short', ${id}, 'x')`
			);
			await rejects(
				ctx,
				ctx.sql`INSERT INTO decks (id, user_id, name) VALUES ('abc-efghij', ${id}, 'x')`
			);
			await rejects(
				ctx,
				ctx.sql`INSERT INTO decks (id, user_id, name) VALUES ('0123456789', ${id}, '')`
			);
			await rejects(
				ctx,
				ctx.sql`INSERT INTO decks (id, user_id, name, visibility) VALUES ('0123456789', ${id}, 'x', 'unlisted')`
			);
			await rejects(
				ctx,
				ctx.sql`INSERT INTO decks (id, user_id, name, description) VALUES ('0123456789', ${id}, 'x', ${'d'.repeat(5001)})`
			);
			for (const [board, quantity] of [
				['side', 0],
				['side', 251],
				['sideboard', 1]
			] as const)
				await rejects(
					ctx,
					ctx.sql`INSERT INTO deck_cards (deck_id, board, oracle_id, card_name, quantity)
						VALUES ('abcdefghij', ${board}, gen_random_uuid(), 'x', ${quantity})`
				);
		});
	});

	it('delete everything of a user in cascade, and nothing of the others', async () => {
		await withTestDb(async (ctx) => {
			const jace = await seedUser(ctx, 'Jace', 'abcdefghij');
			await seedUser(ctx, 'Liliana', 'klmnopqrst');
			await ctx.sql`DELETE FROM users WHERE id = ${jace}`;
			for (const table of ['users', 'accounts', 'sessions', 'decks', 'deck_cards']) {
				const [{ n }] = await ctx.sql<
					{ n: number }[]
				>`SELECT count(*)::int AS n FROM ${ctx.sql(table)}`;
				expect(n, table).toBe(1);
			}
		});
	});

	it('keep decks when the card tables are emptied (no foreign keys towards them)', async () => {
		await withTestDb(async (ctx) => {
			await seedUser(ctx);
			await ctx.sql`DELETE FROM printings`;
			await ctx.sql`DELETE FROM oracle_cards`;
			const [{ n }] = await ctx.sql<{ n: number }[]>`SELECT count(*)::int AS n FROM deck_cards`;
			expect(n).toBe(1);
			const fks = await ctx.sql<{ target: string }[]>`
				SELECT confrelid::regclass::text AS target FROM pg_constraint
				WHERE contype = 'f' AND conrelid IN ('decks'::regclass, 'deck_cards'::regclass)`;
			expect(fks.map((f) => f.target).sort()).toEqual(['decks', 'users']);
		});
	});
});
