import type postgres from 'postgres';
import type { Db } from '../db/client.ts';
import { loadIndex, type SearchIndex } from './build.ts';

export interface HolderOptions {
	/** Costruisce l'indice (iniettabile nei test). Default: `loadIndex`. */
	loader?: (db: Db) => Promise<SearchIndex>;
	/** Primo ritardo del retry dopo un caricamento fallito; raddoppia a ogni errore. Default 1000 ms. */
	retryBaseMs?: number;
	/** Tetto del ritardo del retry. Default 60 000 ms. */
	retryMaxMs?: number;
}

type Settings = Required<HolderOptions>;
const DEFAULTS: Settings = { loader: loadIndex, retryBaseMs: 1000, retryMaxMs: 60_000 };

let settings: Settings = DEFAULTS;
let current: SearchIndex | null = null;
let inflight: Promise<void> | null = null;
let pending = false;
let failures = 0;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let epoch = 0; // cambia a ogni (ri)avvio: i timer di un avvio precedente non fanno più nulla
let listener: { unlisten: () => Promise<void> } | null = null;

/** L'indice corrente, o `null` finché il primo caricamento non è finito (o se il database è vuoto). */
export function getIndex(): SearchIndex | null {
	return current;
}

/**
 * Coda dei caricamenti, condivisa tra le istanze di questo modulo: in sviluppo Vite lo rivaluta a
 * ogni modifica e il holder nuovo partirebbe mentre il vecchio sta ancora costruendo il suo indice
 * (~1 GB ciascuno): con più ricariche ravvicinate il processo finiva la memoria. Un caricamento
 * alla volta; quello di un holder fermato nel frattempo non parte.
 */
const LOAD_QUEUE = Symbol.for('tapped.index.loadQueue');
type WithQueue = typeof globalThis & { [LOAD_QUEUE]?: Promise<void> };

function enqueue<T>(run: () => Promise<T>): Promise<T> {
	const scope = globalThis as WithQueue;
	const result = (scope[LOAD_QUEUE] ?? Promise.resolve()).then(run);
	scope[LOAD_QUEUE] = result.then(
		() => undefined,
		() => undefined
	);
	return result;
}

/** Un tentativo di caricamento. `true` = riuscito (anche con database vuoto), `false` = errore. */
async function attempt(db: Db): Promise<boolean> {
	const own = epoch;
	try {
		return await enqueue(async () => {
			if (own !== epoch) return true; // il holder è stato fermato mentre aspettava
			const next = await settings.loader(db);
			if (own !== epoch) return true; // il holder è stato riavviato nel frattempo
			// Un database vuoto non sostituisce nulla: `getIndex()` resta com'era.
			if (next.cards.length > 0) current = next;
			return true;
		});
	} catch (err) {
		console.error('[index] ricarica fallita, tengo il vecchio indice:', err);
		return false;
	}
}

/** Senza indice per colpa di un errore (non di un database vuoto) riprova con backoff esponenziale. */
function scheduleRetry(db: Db): void {
	if (retryTimer) return;
	const delay = Math.min(settings.retryBaseMs * 2 ** failures, settings.retryMaxMs);
	failures++;
	const own = epoch;
	retryTimer = setTimeout(() => {
		retryTimer = null;
		if (own === epoch) void reload(db);
	}, delay);
	retryTimer.unref();
}

function clearRetry(): void {
	if (retryTimer) clearTimeout(retryTimer);
	retryTimer = null;
	failures = 0;
}

/**
 * Ricarica l'indice da Postgres, una alla volta: se una ricarica è in corso ne segna una in più
 * da fare subito dopo (più notifiche ravvicinate si fondono). La promessa risolve quando la catena
 * è finita. Non rifiuta mai: in caso di errore tiene il vecchio indice e lo scrive nel log.
 */
function reload(db: Db): Promise<void> {
	if (inflight) {
		pending = true;
		return inflight;
	}
	const own = epoch;
	const run = (async () => {
		try {
			let ok: boolean;
			do {
				pending = false;
				ok = await attempt(db);
			} while (pending);
			if (own !== epoch) return;
			if (ok) clearRetry();
			else if (current === null) scheduleRetry(db);
		} finally {
			inflight = null;
		}
	})();
	inflight = run;
	return run;
}

async function stopListening(): Promise<void> {
	const previous = listener;
	listener = null;
	await previous?.unlisten().catch(() => undefined);
}

/**
 * Registra `LISTEN cards_updated` e carica l'indice da `onlisten`, che postgres.js richiama sia alla
 * prima connessione sia a ogni riconnessione: così nessuna notifica persa tra caricamento e LISTEN
 * (o durante un'interruzione) lascia l'indice vecchio. Risolve dopo il primo tentativo di caricamento.
 */
export async function startIndexHolder(
	db: Db,
	sql: postgres.Sql,
	options: HolderOptions = {}
): Promise<void> {
	await stopListening();
	clearRetry();
	epoch++;
	settings = { ...DEFAULTS, ...options };

	let first: Promise<void> | null = null;
	try {
		const request = await sql.listen(
			'cards_updated',
			() => void reload(db),
			() => {
				const started = reload(db);
				first ??= started;
			}
		);
		listener = { unlisten: () => request.unlisten() };
	} catch (err) {
		// postgres.js riprova da solo il LISTEN e richiama `onlisten`; intanto il retry sotto copre il caricamento.
		console.error('[index] LISTEN cards_updated fallito:', err);
	}
	await (first ?? reload(db));
}

/** Ferma ascolto e retry e dimentica l'indice. */
export async function stopIndexHolder(): Promise<void> {
	await stopListening();
	clearRetry();
	epoch++;
	settings = DEFAULTS;
	current = null;
	inflight = null;
	pending = false;
}

/** Solo per i test. */
export const __resetIndexHolderForTests = stopIndexHolder;

// In sviluppo Vite rivaluta i moduli del server a ogni modifica: il holder vecchio va fermato,
// altrimenti il suo LISTEN tiene in vita il vecchio indice (~1,5 GB a ogni ricarica, fino al crash).
if (import.meta.hot) {
	const stop = () => void stopIndexHolder();
	import.meta.hot.dispose(stop);
	import.meta.hot.on('vite:beforeFullReload', stop);
}
