import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema.ts';

export type Db = PostgresJsDatabase<typeof schema>;

/**
 * Opens a pooled Postgres connection (max 10) and wraps it with Drizzle.
 * `max_lifetime: null`: postgres.js closes every connection after 30-60 minutes by default, reserved
 * ones included. The jobs hold their advisory lock on a reserved connection for the whole run (the
 * price job lasts over an hour): once closed under them, the unlock hung or crashed the process.
 */
export function createDb(url: string): { db: Db; sql: postgres.Sql } {
	const sql = postgres(url, { max: 10, max_lifetime: null });
	const db = drizzle(sql, { schema });
	return { db, sql };
}
