import { building } from '$app/env';
import { sequence, type Handle, type ServerInit } from '@sveltejs/kit/hooks';
import { db, sql } from '#lib/server/db/index.ts';
import { startIndexHolder } from '#lib/server/index/holder.ts';
import { handleParaglide } from '#lib/server/paraglide-handle.ts';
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

export const handle: Handle = sequence(handleRateLimit, handleParaglide);
