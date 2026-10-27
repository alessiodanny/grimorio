import { building } from '$app/env';
import { sequence, type Handle, type ServerInit } from '@sveltejs/kit/hooks';
import { getTextDirection } from '#lib/paraglide/runtime.js';
import { paraglideMiddleware } from '#lib/paraglide/server.js';
import { db, sql } from '#lib/server/db/index.ts';
import { startIndexHolder } from '#lib/server/index/holder.ts';
import { createRateLimiter } from '#lib/server/rate-limit.ts';
import { createRateLimitHandle } from '#lib/server/rate-limit-handle.ts';

/** Avvia il caricamento dell'indice senza bloccare l'avvio del server: il holder ritenta da solo. */
export const init: ServerInit = () => {
	if (building) return;
	startIndexHolder(db, sql).catch((err) =>
		console.error("[index] avvio dell'indice fallito:", err)
	);
};

const limiter = createRateLimiter({ limit: 120, windowMs: 60_000 });

const handleRateLimit = createRateLimitHandle(limiter);

const handleParaglide: Handle = ({ event, resolve }) => {
	// `/` non ha prefisso di lingua: la pagina lo reindirizza a /it o /en senza passare da Paraglide.
	if (event.url.pathname === '/') return resolve(event);
	return paraglideMiddleware(event.request, ({ request, locale }) => {
		return resolve(
			{ ...event, request },
			{
				transformPageChunk: ({ html }) =>
					html
						.replace('%paraglide.lang%', locale)
						.replace('%paraglide.dir%', getTextDirection(locale))
			}
		);
	});
};

export const handle: Handle = sequence(handleRateLimit, handleParaglide);
