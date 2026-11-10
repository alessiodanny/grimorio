import { unreadCount } from '#lib/server/alerts/repo.ts';
import { signInEnabled } from '#lib/server/auth/instance.ts';
import { db } from '#lib/server/db/index.ts';
import { nlEnabled } from '#lib/server/nl/instance.ts';
import { scanEnabled } from '#lib/server/scan/instance.ts';
import type { LayoutServerLoad } from './$types';

/**
 * Dati di tutte le pagine: se la ricerca in linguaggio naturale è accesa (l'interruttore c'è solo allora),
 * se l'accesso è attivo e chi è entrato (fase 4: solo il nome, per l'intestazione), e i suoi avvisi non letti
 * (fase 10 §7.1: il numero sulla campanella).
 */
export const load: LayoutServerLoad = async ({ locals, depends }) => {
	// /notifications invalidates it once the alerts are read: the bell follows on every page
	depends('app:alerts');
	return {
		nlEnabled: nlEnabled(),
		// the privacy page tells about the card scan only when it is on (fase 10 parte H §4)
		scanEnabled: scanEnabled(),
		authEnabled: signInEnabled(),
		user: locals.user ? { name: locals.user.displayName } : null,
		unreadAlerts: locals.user ? await unreadCount(db, locals.user.id) : 0
	};
};
