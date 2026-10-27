import { json } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { isApiRequest } from '#lib/routing.ts';
import type { RateLimiter } from './rate-limit.ts';

const HEALTH_ROUTE = '/api/health';

/**
 * Limita per IP le richieste all'API; `now` è iniettabile per i test. Decide sulla route scelta da
 * SvelteKit (`event.route.id`), quindi non dipende da come è scritto il percorso; il controllo
 * sul percorso resta come rete di sicurezza.
 */
export function createRateLimitHandle(limiter: RateLimiter, now: () => number = Date.now): Handle {
	return ({ event, resolve }) => {
		// L'healthcheck di Docker gira ogni pochi secondi dall'interno, senza gli header del proxy.
		if (event.route.id === HEALTH_ROUTE) return resolve(event);
		if (!event.route.id?.startsWith('/api/') && !isApiRequest(event.url)) return resolve(event);
		// Una sola fonte: adapter-node la legge da X-Forwarded-For (ADDRESS_HEADER, XFF_DEPTH), che Caddy
		// scrive con il client_ip preso da CF-Connecting-IP; in sviluppo, senza proxy, è l'indirizzo del socket.
		const ip = event.getClientAddress();
		const { ok, retryAfterS } = limiter.check(ip, now());
		if (ok) return resolve(event);
		return json(
			{ error: { message: 'Troppe richieste' } },
			{ status: 429, headers: { 'Retry-After': String(retryAfterS) } }
		);
	};
}
