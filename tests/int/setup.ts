import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { afterAll, beforeAll } from 'vitest';
import { createDb } from '../../src/lib/server/db/client';

const MIGRATIONS_FOLDER = fileURLToPath(
	new URL('../../src/lib/server/db/migrations', import.meta.url)
);
const TEMPLATE_DB = 'tapped_template';

export type TestDbContext = ReturnType<typeof createDb> & { url: string };

type Harness = { container: StartedPostgreSqlContainer; admin: postgres.Sql };

// One container per test file (module state is isolated per file by Vitest).
let harness: Promise<Harness> | undefined;

function urlFor(container: StartedPostgreSqlContainer, database: string): string {
	const url = new URL(container.getConnectionUri());
	url.pathname = `/${database}`;
	return url.toString();
}

async function start(): Promise<Harness> {
	const container = await new PostgreSqlContainer('postgres:17').start();
	const admin = postgres(urlFor(container, 'postgres'), { max: 1 });
	// Migrate once into a template database; every test clones it.
	await admin.unsafe(`CREATE DATABASE ${TEMPLATE_DB}`);
	const template = createDb(urlFor(container, TEMPLATE_DB));
	try {
		await migrate(template.db, { migrationsFolder: MIGRATIONS_FOLDER });
	} finally {
		await template.sql.end();
	}
	return { container, admin };
}

/**
 * Runs `fn` against a fresh, fully migrated database (cloned from a template),
 * and drops it afterwards. The Postgres container is started lazily and shared
 * by all calls within the same test file.
 */
export async function withTestDb(fn: (ctx: TestDbContext) => Promise<void>): Promise<void> {
	harness ??= start();
	const { container, admin } = await harness;
	const name = `t_${randomUUID().replaceAll('-', '')}`;
	await admin.unsafe(`CREATE DATABASE ${name} TEMPLATE ${TEMPLATE_DB}`);
	const url = urlFor(container, name);
	const conn = createDb(url);
	try {
		await fn({ ...conn, url });
	} finally {
		await conn.sql.end();
		await admin.unsafe(`DROP DATABASE ${name} WITH (FORCE)`);
	}
}

// Start the container before the tests, under the hook timeout (120 s): started lazily inside the
// first test, it ate that test's 30 s and timed out when many files start their Postgres at once.
beforeAll(async () => {
	harness ??= start();
	await harness;
});

afterAll(async () => {
	if (!harness) return;
	const { container, admin } = await harness;
	harness = undefined;
	await admin.end();
	await container.stop();
}, 60_000);
