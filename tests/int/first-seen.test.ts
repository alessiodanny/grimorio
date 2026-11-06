import { describe, expect, it } from 'vitest';
import { recordFirstSeen } from '../../src/lib/server/import/first-seen.ts';
import { useSeededDb } from './seed';

const seeded = useSeededDb();
const sqlOf = () => seeded().ctx.sql;
const TODAY = '2026-11-06';

describe('recordFirstSeen (fase 10 §9)', () => {
	it('the first time every card is «already seen»; after that a new card gets the day', async () => {
		const sql = sqlOf();
		await sql`TRUNCATE oracle_first_seen`;
		const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM oracle_cards`;

		expect(await recordFirstSeen(sql, TODAY)).toEqual({ added: n, baseline: true });
		const [{ dated }] = await sql<{ dated: number }[]>`
			SELECT count(*)::int AS dated FROM oracle_first_seen WHERE first_seen IS NOT NULL`;
		expect(dated).toBe(0);

		const [card] = await sql<{ oracle_id: string }[]>`SELECT oracle_id FROM oracle_cards LIMIT 1`;
		await sql`DELETE FROM oracle_first_seen WHERE oracle_id = ${card.oracle_id}`;
		expect(await recordFirstSeen(sql, TODAY)).toEqual({ added: 1, baseline: false });
		const [row] = await sql<{ first_seen: string }[]>`
			SELECT first_seen::text FROM oracle_first_seen WHERE oracle_id = ${card.oracle_id}`;
		expect(row.first_seen).toBe(TODAY);
		expect(await recordFirstSeen(sql, TODAY)).toEqual({ added: 0, baseline: false });
	});
});
