import { createReadStream } from 'node:fs';
import { pipeline } from 'node:stream';
import { getTableColumns, type Table } from 'drizzle-orm';
import type postgres from 'postgres';
import streamArray from 'stream-json/streamers/stream-array.js';
import { oracleCards, printings, priceSnapshots, rulings, sets } from '../db/schema.ts';
import { mapOracle, mapPrinting, mapPriceSnapshot, mapRuling, mapSet } from '../scryfall/map.ts';

export const BATCH_SIZE = 1000;
/** A staging table with more than this share of rows missing versus the live one fails the import. */
export const MAX_DROP = 0.05;

// A raw Scryfall object (see map.ts).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;

type Sql = postgres.Sql;
/** Anything that can run a query: the pool or a transaction. */
type Queryer = Pick<Sql, 'unsafe'>;

/** Live table -> its staging table, in swap (insert) order: parents before children. */
const STAGED = [
	['oracle_cards', oracleCards],
	['printings', printings],
	['rulings', rulings],
	['sets', sets],
	['price_snapshots', priceSnapshots]
] as const;

const stagingName = (name: string) => `${name}_staging`;

/** Drops the staging tables that exist (checked first: DROP IF EXISTS would emit a notice per table). */
export async function dropStaging(sql: Sql): Promise<void> {
	const names = STAGED.map(([name]) => stagingName(name));
	const existing = await sql<{ tablename: string }[]>`
		SELECT tablename FROM pg_tables
		WHERE schemaname = current_schema() AND tablename IN ${sql(names)}`;
	for (const { tablename } of existing) await sql.unsafe(`DROP TABLE ${tablename}`);
}

/** Fresh UNLOGGED copies of the live tables (columns, NOT NULL and defaults, no indexes or FKs). */
export async function createStaging(sql: Sql): Promise<void> {
	await dropStaging(sql);
	for (const [name] of STAGED) {
		await sql.unsafe(
			`CREATE UNLOGGED TABLE ${stagingName(name)} (LIKE ${name} INCLUDING DEFAULTS)`
		);
	}
}

/** The elements of a top-level JSON array file, one at a time, never holding the file in memory. */
export async function* readJsonArray(path: string): AsyncGenerator<Json> {
	const items = pipeline(
		createReadStream(path),
		streamArray.withParserAsStream(),
		() => {} // errors surface through the iteration below
	);
	for await (const { value } of items as AsyncIterable<{ value: Json }>) yield value;
}

/**
 * Batch INSERT into `<name>_staging`: the rows travel as one JSON parameter and Postgres converts
 * them with json_populate_recordset (no parameter limit, no per-column type handling). Row keys
 * are the Drizzle property names of `table`; `skip` leaves columns to their defaults
 * (e.g. the serial id of rulings).
 */
async function insertRows(
	sql: Sql,
	name: string,
	table: Table,
	rows: Record<string, unknown>[],
	skip: string[] = []
): Promise<void> {
	if (rows.length === 0) return;
	const columns = Object.entries(getTableColumns(table)).filter(([key]) => !skip.includes(key));
	const dbRows = rows.map((row) =>
		Object.fromEntries(columns.map(([key, col]) => [col.name, row[key] ?? null]))
	);
	const staging = stagingName(name);
	const list = columns.map(([, col]) => `"${col.name}"`).join(', ');
	await sql.unsafe(
		`INSERT INTO ${staging} (${list})
		 SELECT ${list} FROM json_populate_recordset(null::${staging}, $1::json)`,
		[JSON.stringify(dbRows)]
	);
}

/** Reads `path` and inserts the mapped rows into staging in batches of BATCH_SIZE. */
async function loadFile(
	path: string,
	handle: (json: Json, batches: Map<string, Record<string, unknown>[]>) => void,
	flush: (batches: Map<string, Record<string, unknown>[]>) => Promise<void>
): Promise<void> {
	const batches = new Map<string, Record<string, unknown>[]>();
	let pending = 0;
	for await (const json of readJsonArray(path)) {
		handle(json, batches);
		if (++pending >= BATCH_SIZE) {
			await flush(batches);
			batches.clear();
			pending = 0;
		}
	}
	await flush(batches);
}

export async function loadOracleCards(sql: Sql, path: string): Promise<void> {
	await loadFile(
		path,
		(json, b) => push(b, 'oracle_cards', mapOracle(json)),
		async (b) => insertRows(sql, 'oracle_cards', oracleCards, b.get('oracle_cards') ?? [])
	);
}

/** Loads every printing and, for those with a price, the day's price snapshot. */
export async function loadPrintings(sql: Sql, path: string, today: string): Promise<void> {
	await loadFile(
		path,
		(json, b) => {
			push(b, 'printings', mapPrinting(json));
			const snapshot = mapPriceSnapshot(json, today);
			if (snapshot) push(b, 'price_snapshots', snapshot);
		},
		async (b) => {
			await insertRows(sql, 'printings', printings, b.get('printings') ?? []);
			await insertRows(sql, 'price_snapshots', priceSnapshots, b.get('price_snapshots') ?? []);
		}
	);
}

export async function loadRulings(sql: Sql, path: string): Promise<void> {
	await loadFile(
		path,
		(json, b) => push(b, 'rulings', mapRuling(json)),
		async (b) => insertRows(sql, 'rulings', rulings, b.get('rulings') ?? [], ['id'])
	);
}

export async function loadSets(sql: Sql, raw: unknown[]): Promise<void> {
	for (let i = 0; i < raw.length; i += BATCH_SIZE) {
		const rows = raw.slice(i, i + BATCH_SIZE).map((s) => mapSet(s as Json));
		await insertRows(sql, 'sets', sets, rows);
	}
}

function push(batches: Map<string, Record<string, unknown>[]>, name: string, row: object) {
	const list = batches.get(name) ?? [];
	list.push(row as Record<string, unknown>);
	batches.set(name, list);
}

const countOf = async (sql: Queryer, table: string): Promise<number> =>
	(await sql.unsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM ${table}`))[0].n;

/** Row counts of the staging tables, keyed by live table name. */
export async function stagingCounts(sql: Queryer): Promise<Record<string, number>> {
	const counts: Record<string, number> = {};
	for (const [name] of STAGED) counts[name] = await countOf(sql, stagingName(name));
	return counts;
}

/**
 * Fails when oracle_cards or printings would shrink by more than MAX_DROP versus the live
 * tables. An empty live table (first import) is never compared.
 */
export async function assertSanity(sql: Queryer, staged: Record<string, number>): Promise<void> {
	for (const name of ['oracle_cards', 'printings']) {
		const live = await countOf(sql, name);
		if (live === 0) continue;
		const drop = (live - staged[name]) / live;
		if (drop > MAX_DROP) {
			throw new Error(
				`Controllo di sanità fallito: ${name}_staging ha ${staged[name]} righe contro ${live} attuali ` +
					`(-${(drop * 100).toFixed(1)}%, soglia ${MAX_DROP * 100}%)`
			);
		}
	}
}

const columnList = (table: Table, skip: string[] = []) =>
	Object.entries(getTableColumns(table))
		.filter(([key]) => !skip.includes(key))
		.map(([, col]) => `"${col.name}"`)
		.join(', ');

/**
 * Replaces the live data with the staged one in a single transaction, after re-running the
 * sanity check inside it (DELETE + INSERT...SELECT,
 * not table renames, so foreign keys stay valid and readers are never blocked), records the
 * day's price snapshots and sends NOTIFY, which Postgres delivers only if the transaction commits.
 * Returns the staged row counts.
 */
export async function swapStaging(sql: Sql): Promise<Record<string, number>> {
	return sql.begin(async (tx) => {
		// The binding sanity check: counts are taken inside the transaction, right before the
		// first DELETE, so they describe exactly what is about to replace the live data.
		const staged = await stagingCounts(tx);
		await assertSanity(tx, staged);
		// Children first, then parents.
		for (const name of ['rulings', 'printings', 'oracle_cards', 'sets']) {
			await tx.unsafe(`DELETE FROM ${name}`);
		}
		const copy = (name: string, table: Table, skip: string[] = [], where = '', tail = '') =>
			tx.unsafe(
				`INSERT INTO ${name} (${columnList(table, skip)})
				 SELECT ${columnList(table, skip)} FROM ${stagingName(name)} ${where} ${tail}`
			);
		await copy('oracle_cards', oracleCards);
		await copy('printings', printings);
		// A ruling for an oracle id that is not in the bulk would break the foreign key.
		await copy(
			'rulings',
			rulings,
			['id'],
			'WHERE oracle_id IN (SELECT oracle_id FROM oracle_cards)'
		);
		await copy('sets', sets);
		await copy('price_snapshots', priceSnapshots, [], '', 'ON CONFLICT DO NOTHING');
		await tx.unsafe('NOTIFY cards_updated');
		return staged;
	});
}
