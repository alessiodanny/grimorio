import { signInEnabled } from '#lib/server/auth/instance.ts';
import { nlEnabled } from '#lib/server/nl/instance.ts';
import type { LayoutServerLoad } from './$types';

/**
 * Dati di tutte le pagine: se la ricerca in linguaggio naturale è accesa (l'interruttore c'è solo allora),
 * se l'accesso è attivo e chi è entrato (fase 4: solo il nome, per l'intestazione).
 */
export const load: LayoutServerLoad = ({ locals }) => ({
	nlEnabled: nlEnabled(),
	authEnabled: signInEnabled(),
	user: locals.user ? { name: locals.user.displayName } : null
});
