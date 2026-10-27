import { DATABASE_URL } from '$app/env/private';
import { createDb } from './client';

if (!DATABASE_URL) throw new Error('DATABASE_URL is not set');

export const { db, sql } = createDb(DATABASE_URL);

// In sviluppo ogni ricarica dei moduli del server crea un nuovo pool: chiudi quello vecchio.
if (import.meta.hot) {
	const close = () => void sql.end({ timeout: 1 });
	import.meta.hot.dispose(close);
	import.meta.hot.on('vite:beforeFullReload', close);
}
