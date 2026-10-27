export interface RateLimiterOptions {
	limit: number;
	windowMs: number;
	/** Ogni quante chiamate a `check` si eliminano le finestre scadute. Default 1000. */
	sweepEvery?: number;
}

export interface RateLimiter {
	check(ip: string, now: number): { ok: boolean; retryAfterS: number };
	/** Numero di IP tracciati (per i test). */
	size(): number;
}

/** Limite a finestra fissa per IP, contato in memoria. Le finestre scadute si eliminano a intervalli. */
export function createRateLimiter({
	limit,
	windowMs,
	sweepEvery = 1000
}: RateLimiterOptions): RateLimiter {
	const windows = new Map<string, { start: number; count: number }>();
	let calls = 0;

	return {
		check(ip, now) {
			if (++calls % sweepEvery === 0) {
				for (const [key, w] of windows) if (now - w.start >= windowMs) windows.delete(key);
			}
			let w = windows.get(ip);
			if (!w || now - w.start >= windowMs) {
				w = { start: now, count: 0 };
				windows.set(ip, w);
			}
			if (w.count < limit) {
				w.count++;
				return { ok: true, retryAfterS: 0 };
			}
			return { ok: false, retryAfterS: Math.max(1, Math.ceil((w.start + windowMs - now) / 1000)) };
		},
		size: () => windows.size
	};
}
