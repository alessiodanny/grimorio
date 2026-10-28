/**
 * Importing a deck list (spec fase 4 §6.3): parse, match the names, and report what was not
 * understood. Nothing is saved here. At most 30 imports per user per hour (§4.5).
 */
import { parseDeckFile } from '#lib/deck/file-import.ts';
import type { LineError, ParsedLine } from '#lib/deck/text-import.ts';
import type { SearchIndex } from '../index/build.ts';
import { createRateLimiter } from '../rate-limit.ts';
import { DECK_LIMITS } from './limits.ts';
import { resolveNames, type NameWarning } from './names.ts';
import type { NewDeckCard } from './repo.ts';

export interface ImportPreview {
	cards: NewDeckCard[];
	/** Copies recognized, per board. */
	counts: Record<NewDeckCard['board'], number>;
	unresolved: Array<Pick<ParsedLine, 'line' | 'raw' | 'name'>>;
	errors: LineError[];
	warnings: NameWarning[];
}

export const textTooLong = (text: string) =>
	new TextEncoder().encode(text).length > DECK_LIMITS.importTextBytes;

export function previewImport(index: SearchIndex, text: string): ImportPreview {
	const { lines, errors } = parseDeckFile(text);
	const { resolved, unresolved, warnings } = resolveNames(index, lines);
	const counts = { commander: 0, main: 0, side: 0, maybe: 0 };
	for (const r of resolved) counts[r.board] += r.quantity;
	return {
		cards: resolved.map((r) => ({
			board: r.board,
			oracleId: r.oracleId,
			printingId: r.printingId,
			cardName: r.cardName,
			quantity: r.quantity
		})),
		counts,
		unresolved: unresolved.map(({ line, raw, name }) => ({ line, raw, name })),
		errors,
		warnings
	};
}

const HOUR_MS = 3_600_000;
const limiter = createRateLimiter({ limit: DECK_LIMITS.importsPerHour, windowMs: HOUR_MS });

/** Counts one import of the user; false (with the seconds to wait) once over the limit. */
export function allowImport(
	userId: string,
	now: number = Date.now()
): { ok: boolean; retryAfterS: number } {
	return limiter.check(`import:${userId}`, now);
}
