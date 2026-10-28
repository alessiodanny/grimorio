/**
 * Importing a collection file (spec fase 4 §7.3): read it, match its rows, and save them only when
 * confirmed. Used by the import page and by the internal API.
 */
import { inArray } from 'drizzle-orm';
import { readCollectionFile } from '#lib/collection/formats.ts';
import type { FileFormat, RowError } from '#lib/collection/types.ts';
import type { Db } from '../db/client.ts';
import { printings, sets } from '../db/schema.ts';
import { allowImport } from '../deck/import.ts';
import { nameKey } from '../deck/names.ts';
import type { SearchIndex } from '../index/build.ts';
import { COLLECTION_LIMITS } from './limits.ts';
import { importItems } from './repo.ts';
import {
	resolveRows,
	type ResolveContext,
	type ResolvedItem,
	type ResolveWarning
} from './resolve.ts';

/** What the preview shows: never the whole list of rows, only counts and the lines to check. */
export interface CollectionPreview {
	format: FileFormat;
	rows: number;
	copies: number;
	errors: Array<RowError | { line: number; raw: string; code: 'not-found' }>;
	warnings: Array<{ line: number; code: ResolveWarning }>;
}

export type ImportOutcome =
	| { status: 'preview' | 'saved'; preview: CollectionPreview }
	| { status: 'columns'; columns: string[] }
	| { status: 'too-large' | 'loading' | 'rate-limited' | 'limit' | 'empty'; retryAfterS?: number };

/** At most this many errors and warnings in the answer: a broken file of 50 000 rows is not a 50 000-row page. */
const SHOWN = 200;

async function contextFor(db: Db, ids: string[]): Promise<ResolveContext> {
	const [byId, setRows] = await Promise.all([
		ids.length
			? db
					.select({
						id: printings.id,
						set: printings.setCode,
						cn: printings.collectorNumber,
						lang: printings.lang
					})
					.from(printings)
					.where(inArray(printings.id, ids))
			: Promise.resolve([]),
		db.select({ code: sets.code, name: sets.name }).from(sets)
	]);
	return {
		printingsById: new Map(
			byId.map((p) => [p.id, { set: p.set.toLowerCase(), cn: p.cn, lang: p.lang.toLowerCase() }])
		),
		setCodeByName: new Map(setRows.map((s) => [nameKey(s.name), s.code.toLowerCase()]))
	};
}

export const fileTooLarge = (bytes: number) => bytes > COLLECTION_LIMITS.fileBytes;

/** Reads and matches a file; with `save`, stores it (`add` or `replace`) in one transaction. */
export async function importCollection(
	db: Db,
	index: SearchIndex | null,
	userId: string,
	text: string,
	opts: { mode: 'add' | 'replace'; save: boolean; now?: number }
): Promise<ImportOutcome> {
	if (fileTooLarge(new TextEncoder().encode(text).length)) return { status: 'too-large' };
	if (!index) return { status: 'loading' };
	const file = readCollectionFile(text);
	if (!file.ok) return { status: 'columns', columns: file.columns };
	const ids = [...new Set(file.rows.flatMap((r) => (r.scryfallId ? [r.scryfallId] : [])))];
	const { items, errors, warnings } = resolveRows(index, file.rows, await contextFor(db, ids));
	const raw = new Map(text.split(/\r?\n/).map((line, i) => [i + 1, line]));
	const preview: CollectionPreview = {
		format: file.format,
		rows: items.length,
		copies: items.reduce((n, i) => n + i.quantity, 0),
		errors: [
			...file.errors,
			...errors.map((e) => ({ line: e.line, raw: raw.get(e.line) ?? '', code: e.code }))
		]
			.sort((a, b) => a.line - b.line)
			.slice(0, SHOWN),
		warnings: warnings.slice(0, SHOWN)
	};
	if (!opts.save) return { status: 'preview', preview };
	if (items.length === 0) return { status: 'empty' };
	const allowed = allowImport(userId, opts.now);
	if (!allowed.ok) return { status: 'rate-limited', retryAfterS: allowed.retryAfterS };
	const saved = await importItems(db, userId, items as ResolvedItem[], opts.mode);
	return saved === 'limit' ? { status: 'limit' } : { status: 'saved', preview };
}
