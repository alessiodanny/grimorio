import { building } from '$app/env';
import { TAPPED_API_LIMIT_PER_MINUTE } from '$app/env/private';
import {
	sequence,
	type Handle,
	type HandleServerError,
	type ServerInit
} from '@sveltejs/kit/hooks';
import { createSessionHandle } from '#lib/server/auth/handle.ts';
import { db, sql } from '#lib/server/db/index.ts';
import { startIndexHolder } from '#lib/server/index/holder.ts';
import { handleParaglide } from '#lib/server/paraglide-handle.ts';
import { createRateLimiter } from '#lib/server/rate-limit.ts';
import { createRateLimitHandle } from '#lib/server/rate-limit-handle.ts';
import { createUsageHandle } from '#lib/server/usage/handle.ts';
import { usage } from '#lib/server/usage/instance.ts';

/** Avvia il caricamento dell'indice senza bloccare l'avvio del server: il holder ritenta da solo. */
export const init: ServerInit = () => {
	if (building) return;
	startIndexHolder(db, sql).catch((err) =>
		console.error("[index] avvio dell'indice fallito:", err)
	);
};

// Gli e2e alzano il limite: tutti i loro worker sono un solo IP (vedi tests/e2e/global-setup.ts).
const limiter = createRateLimiter({
	limit: Number(TAPPED_API_LIMIT_PER_MINUTE) || 120,
	windowMs: 60_000
});
// Anche senza traffico gli IP scaduti escono dalla memoria entro un minuto (lo promette /privacy).
const sweepTimer = setInterval(() => limiter.sweep(Date.now()), 60_000);
sweepTimer.unref();
import.meta.hot?.dispose(() => clearInterval(sweepTimer));

const handleRateLimit = createRateLimitHandle(limiter);

// Dopo il rate limit (un IP oltre il limite non tocca il database), prima di Paraglide.
const handleSession = createSessionHandle(() => db);

// fase 11: conta le pagine viste per sezione, dopo che SvelteKit ha risposto
const handleUsage = createUsageHandle(usage);

export const handle: Handle = sequence(
	handleRateLimit,
	handleSession,
	handleParaglide,
	handleUsage
);

/**
 * Errori inattesi: una riga `[error]` nel log con un codice che la pagina d'errore mostra, così una
 * segnalazione si ritrova nel log. Si registra la pagina, non chi l'ha chiesta (niente IP: vedi /privacy).
 */
export const handleError: HandleServerError = ({ kind, error, event }) => {
	// 404, `error(...)` e validazioni sono risposte previste: niente log.
	if (kind !== 'unknown') return;
	const id = crypto.randomUUID().slice(0, 8);
	console.error(`[error] ${id} ${event.request.method} ${event.url.pathname}`, error);
	return { id };
};
