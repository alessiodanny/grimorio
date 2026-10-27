import { error } from '@sveltejs/kit';
import { PUBLIC_SITE_URL } from '$app/env/public';
import { db } from '#lib/server/db/index.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import { getCardByPrinting } from '#lib/server/pages/card.ts';
import type { PageServerLoad } from './$types';

/**
 * Pagina di una stampa (`/card/<set>/<numero>` più `/<lingua>` se non inglese). Senza lingua vale `en`;
 * una combinazione inesistente è un 404. Con l'indice ancora in caricamento la pagina mostra lo stato
 * "Dati in caricamento" (200 ma `no-store`, come i risultati: `load` non può cambiare lo status senza lanciare).
 * `origin` è la base degli URL assoluti dei metadati: `PUBLIC_SITE_URL` o, se manca, quella della richiesta.
 */
export const load: PageServerLoad = async ({ params, url, setHeaders }) => {
	const index = getIndex();
	if (!index) {
		setHeaders({ 'cache-control': 'no-store' });
		return { state: 'loading' as const };
	}
	const detail = await getCardByPrinting(db, index, params.set, params.number, params.lang ?? 'en');
	if (!detail) error(404, 'Not found');
	return { state: 'ok' as const, detail, origin: PUBLIC_SITE_URL ?? url.origin };
};
