import { asc, desc, eq } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { sets } from '../db/schema.ts';

export interface SetSummary {
	code: string;
	name: string;
	setType: string;
	/** `AAAA-MM-GG`; `null` per le espansioni senza data. */
	releasedAt: string | null;
	iconSvgUri: string | null;
	cardCount: number;
}

export interface SetsYear {
	/** Anno di uscita; `0` raccoglie le espansioni senza data (in fondo). */
	year: number;
	sets: SetSummary[];
}

const columns = {
	code: sets.code,
	name: sets.name,
	setType: sets.setType,
	releasedAt: sets.releasedAt,
	iconSvgUri: sets.iconSvgUri,
	cardCount: sets.cardCount
};

const nameCollator = new Intl.Collator('en', { sensitivity: 'base' });

/** Prima le più recenti (senza data in fondo), a parità di data per nome: indipendente dalla collation del database. */
function compareSets(a: SetSummary, b: SetSummary): number {
	if (a.releasedAt !== b.releasedAt) {
		if (a.releasedAt === null) return 1;
		if (b.releasedAt === null) return -1;
		return a.releasedAt < b.releasedAt ? 1 : -1;
	}
	return nameCollator.compare(a.name, b.name) || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0);
}

/**
 * Tutte le espansioni raggruppate per anno di uscita, dall'anno più recente. Dentro un anno
 * vengono prima le più recenti, a parità di data per nome. Non esclude nulla (token e memorabilia compresi).
 */
export async function listSetsByYear(db: Db): Promise<SetsYear[]> {
	const rows: SetSummary[] = (await db.select(columns).from(sets)).sort(compareSets);
	const years: SetsYear[] = [];
	for (const row of rows) {
		const year = row.releasedAt ? Number(row.releasedAt.slice(0, 4)) : 0;
		const last = years.at(-1);
		if (last?.year === year) last.sets.push(row);
		else years.push({ year, sets: [row] });
	}
	return years;
}

/** Un'espansione dal suo codice (senza distinguere maiuscole), o `null` se non esiste. */
export async function getSetByCode(db: Db, code: string): Promise<SetSummary | null> {
	const [row] = await db
		.select(columns)
		.from(sets)
		.where(eq(sets.code, code.toLowerCase()))
		.limit(1);
	return row ?? null;
}

/** I codici di tutte le espansioni (per la sitemap), dalla più recente. */
export async function listSetCodes(db: Db): Promise<string[]> {
	const rows = await db
		.select({ code: sets.code })
		.from(sets)
		.orderBy(desc(sets.releasedAt), asc(sets.code));
	return rows.map((r) => r.code);
}
