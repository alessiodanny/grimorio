import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { createDb } from '../../src/lib/server/db/client.ts';
import { ensureMonthPartitions } from '../../src/lib/server/import/partitions.ts';
import { runImport } from '../../src/lib/server/import/run-import.ts';
import { runPrices } from '../../src/lib/server/prices/run-prices.ts';
import { createFakeCardmarket, createFakeCardTrader } from '../fixtures/fake-prices.ts';
import { createFakeSource } from '../fixtures/fake-source.ts';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const MIGRATIONS_FOLDER = join(ROOT, 'src/lib/server/db/migrations');
const READY_TIMEOUT_MS = 60_000;

async function freePort(): Promise<number> {
	return await new Promise((resolve, reject) => {
		const probe = createServer();
		probe.once('error', reject);
		probe.listen(0, '127.0.0.1', () => {
			const { port } = probe.address() as { port: number };
			probe.close(() => resolve(port));
		});
	});
}

/** L'indice si carica in modo asincrono dopo l'avvio: si aspetta che la ricerca risponda. */
async function waitUntilReady(baseURL: string, server: ChildProcess): Promise<void> {
	const deadline = Date.now() + READY_TIMEOUT_MS;
	let last = 'nessuna risposta';
	while (Date.now() < deadline) {
		if (server.exitCode !== null) throw new Error(`Il server è terminato (${server.exitCode})`);
		try {
			const res = await fetch(`${baseURL}/api/search?q=t:creature`);
			if (res.ok) return;
			last = `HTTP ${res.status}`;
		} catch (err) {
			last = err instanceof Error ? err.message : String(err);
		}
		await new Promise((r) => setTimeout(r, 250));
	}
	throw new Error(`Il server non è pronto dopo ${READY_TIMEOUT_MS} ms (${last})`);
}

function stop(server: ChildProcess): Promise<void> {
	if (server.exitCode !== null) return Promise.resolve();
	return new Promise((resolve) => {
		server.once('exit', () => resolve());
		server.kill('SIGTERM');
		setTimeout(() => server.kill('SIGKILL'), 5_000).unref();
	});
}

/**
 * Postgres 17 in un container, migrazioni, fixture `mini`, build e `node build` su una porta libera.
 * Restituisce la funzione di chiusura (teardown) di Playwright. `PW_SKIP_BUILD=1` riusa `build/`.
 */
export default async function globalSetup(): Promise<() => Promise<void>> {
	const container = await new PostgreSqlContainer('postgres:17').start();
	let server: ChildProcess | undefined;
	const teardown = async () => {
		if (server) await stop(server);
		await container.stop();
	};

	try {
		const databaseUrl = container.getConnectionUri();
		const { db, sql } = createDb(databaseUrl);
		const tmpDir = await mkdtemp(join(tmpdir(), 'tapped-e2e-'));
		try {
			await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
			const result = await runImport({
				db,
				sql,
				source: createFakeSource(),
				tmpDir,
				today: new Date().toISOString().slice(0, 10),
				retryBaseMs: 1
			});
			if (result.status !== 'succeeded')
				throw new Error(`Import fallito: ${JSON.stringify(result)}`);
			const prices = await runPrices({
				db,
				sql,
				sources: { cardmarket: createFakeCardmarket(), cardtrader: createFakeCardTrader() },
				today: new Date().toISOString().slice(0, 10)
			});
			if (prices.cardmarket.status !== 'succeeded' || prices.cardtrader.status !== 'succeeded')
				throw new Error(`Prezzi falliti: ${JSON.stringify(prices)}`);
			// a month of Cardmarket history for Sol Ring TRC 499 of the e2e collection (fase 10 §5), so the
			// collection value chart has something to draw and 30 and 90 days start on different values.
			// The `mini` printing has no Cardmarket product: it gets one here, away from the cards whose
			// page the other tests read with a single day of prices.
			const today = new Date().toISOString().slice(0, 10);
			const ago = (days: number) =>
				new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
			for (const days of [40, 32])
				await ensureMonthPartitions(sql, ago(days), 'cardmarket_price_history');
			await sql`UPDATE printings SET cardmarket_id = 990499
				WHERE id = 'fc817e07-c1f3-469f-9cf7-0945dea7400f'`;
			await sql`INSERT INTO cardmarket_prices_current (id_product, low, trend, avg30, date)
				VALUES (990499, 90, 100, 95, ${today})`;
			await sql`INSERT INTO cardmarket_price_history (id_product, low, trend, avg30, date)
				VALUES (990499, 40, 50, 50, ${ago(40)}), (990499, 70, 80, 80, ${ago(32)}),
					(990499, 90, 100, 95, ${today})`;
		} finally {
			await sql.end();
			await rm(tmpDir, { recursive: true, force: true });
		}

		const port = await freePort();
		const baseURL = `http://127.0.0.1:${port}`;
		const env = {
			...process.env,
			DATABASE_URL: databaseUrl,
			PUBLIC_SITE_URL: baseURL,
			// adapter-node 6 non legge ORIGIN: senza un header del protocollo ogni richiesta è https. Il server
			// di prova è http, e Playwright manda questo header a ogni richiesta (playwright.config.ts).
			PROTOCOL_HEADER: 'x-e2e-proto',
			// come in produzione: import della collezione fino a 10 MB (il default è 512K)
			BODY_SIZE_LIMIT: '11M',
			HOST: '127.0.0.1',
			PORT: String(port),
			// natural-language search on, with the fake translator: no network, no real key ever used
			ANTHROPIC_API_KEY: 'e2e-fake-key',
			NL_MODEL: 'claude-haiku-5-5',
			TAPPED_FAKE_TRANSLATOR: '1',
			// sign-in with the fake provider (phase 4): no Google or Discord in the tests
			TAPPED_FAKE_OAUTH: '1',
			// every worker is 127.0.0.1: with the 120 requests a minute of one visitor, a suite (or a
			// `--repeat-each`) gets 429s and fails at random points
			TAPPED_API_LIMIT_PER_MINUTE: '100000',
			// the owner of the suggestions page (phase 8): a fake account the tests sign in with
			ADMIN_ACCOUNTS: 'fake:e2e-admin'
		};

		if (process.env.PW_SKIP_BUILD !== '1') {
			const build = spawnSync('pnpm', ['build'], { cwd: ROOT, env, encoding: 'utf8' });
			if (build.status !== 0)
				throw new Error(`pnpm build è fallito\n${build.stdout}\n${build.stderr}`);
		}

		server = spawn('node', ['build'], { cwd: ROOT, env, stdio: ['ignore', 'inherit', 'inherit'] });
		await waitUntilReady(baseURL, server);

		process.env.E2E_BASE_URL = baseURL;
		// fase 10 §7: the alerts test writes an alert for its user, as the nightly step would
		process.env.E2E_DATABASE_URL = databaseUrl;
		return teardown;
	} catch (err) {
		await teardown();
		throw err;
	}
}
