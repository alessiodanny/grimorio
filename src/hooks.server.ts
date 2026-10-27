import { building } from '$app/env';
import { json } from '@sveltejs/kit';
import { sequence, type Handle, type ServerInit } from '@sveltejs/kit/hooks';
import { getTextDirection } from '#lib/paraglide/runtime.js';
import { paraglideMiddleware } from '#lib/paraglide/server.js';
import { db, sql } from '#lib/server/db/index.ts';
import { startIndexHolder } from '#lib/server/index/holder.ts';
import { createRateLimiter } from '#lib/server/rate-limit.ts';

/** Avvia il caricamento dell'indice senza bloccare l'avvio del server: il holder ritenta da solo. */
export const init: ServerInit = () => {
	if (building) return;
	startIndexHolder(db, sql).catch((err) =>
		console.error("[index] avvio dell'indice fallito:", err)
	);
};

const limiter = createRateLimiter({ limit: 120, windowMs: 60_000 });

const handleRateLimit: Handle = ({ event, resolve }) => {
	if (!event.url.pathname.startsWith('/api/')) return resolve(event);
	const ip = event.request.headers.get('cf-connecting-ip') ?? event.getClientAddress();
	const { ok, retryAfterS } = limiter.check(ip, Date.now());
	if (ok) return resolve(event);
	return json(
		{ error: { message: 'Troppe richieste' } },
		{ status: 429, headers: { 'Retry-After': String(retryAfterS) } }
	);
};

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
