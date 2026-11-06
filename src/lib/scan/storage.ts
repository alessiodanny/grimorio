/**
 * The burst saved in the browser (spec fase 10 parte H §3) until it is confirmed or emptied: the rows
 * only, never the photos. One key per person; every access may throw (private windows, blocked data).
 */
import { restore, type ScanRow } from './rows.ts';

const VERSION = 1;

export const storageKey = (userId: string) => `tapped.scan.v${VERSION}.${userId}`;

export function saveRows(storage: Storage | null, userId: string, rows: ScanRow[]): void {
	try {
		if (rows.length === 0) storage?.removeItem(storageKey(userId));
		else storage?.setItem(storageKey(userId), JSON.stringify({ version: VERSION, rows }));
	} catch {
		// the list stays in the page only
	}
}

export function loadRows(storage: Storage | null, userId: string): ScanRow[] {
	try {
		const raw = storage?.getItem(storageKey(userId));
		if (!raw) return [];
		const saved = JSON.parse(raw) as { version?: unknown; rows?: unknown };
		if (saved?.version !== VERSION || !Array.isArray(saved.rows)) return [];
		return restore(saved.rows as ScanRow[]);
	} catch {
		return [];
	}
}
