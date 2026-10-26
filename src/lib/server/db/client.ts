import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema.ts';

export type Db = PostgresJsDatabase<typeof schema>;

/** Opens a pooled Postgres connection (max 10) and wraps it with Drizzle. */
export function createDb(url: string): { db: Db; sql: postgres.Sql } {
	const sql = postgres(url, { max: 10 });
	const db = drizzle(sql, { schema });
	return { db, sql };
}
