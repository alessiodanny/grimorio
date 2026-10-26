import type postgres from 'postgres';
import type { Db } from '../db/client.ts';
import { loadIndex, type SearchIndex } from './build.ts';

let current: SearchIndex | null = null;
let running = false;
let pending = false;
let listener: { unlisten: () => Promise<void> } | null = null;

/** L'indice corrente, o `null` finché il primo caricamento non è finito (o se il database è vuoto). */
export function getIndex(): SearchIndex | null {
	return current;
}

/**
 * Ricarica l'indice da Postgres, una alla volta: se una ricarica è in corso ne segna una in più
 * da fare subito dopo. In caso di errore tiene il vecchio indice e lo scrive nel log.
 */
async function reload(db: Db): Promise<void> {
	if (running) {
		pending = true;
		return;
	}
	running = true;
	try {
		do {
			pending = false;
			try {
				const next = await loadIndex(db);
				// Un database vuoto non sostituisce nulla: `getIndex()` resta com'era.
				if (next.cards.length > 0) current = next;
			} catch (err) {
				console.error('[index] ricarica fallita, tengo il vecchio indice:', err);
			}
		} while (pending);
	} finally {
		running = false;
	}
}

/** Primo caricamento, poi `LISTEN cards_updated` per ricaricare l'indice a ogni import riuscito. */
export async function startIndexHolder(db: Db, sql: postgres.Sql): Promise<void> {
	await listener?.unlisten();
	listener = null;
	await reload(db);
	const request = await sql.listen('cards_updated', () => {
		void reload(db);
	});
	listener = { unlisten: () => request.unlisten() };
}

/** Solo per i test: ferma l'ascolto e dimentica l'indice. */
export async function __resetIndexHolderForTests(): Promise<void> {
	await listener?.unlisten().catch(() => undefined);
	listener = null;
	current = null;
	running = false;
	pending = false;
}
