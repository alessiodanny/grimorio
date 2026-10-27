import { error } from '@sveltejs/kit';
import { PUBLIC_SITE_URL } from '$app/env/public';
import { db } from '#lib/server/db/index.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import { getCardByPrinting } from '#lib/server/pages/card.ts';
import { printingRows } from '#lib/ui/card-page.ts';
import type { PageServerLoad } from './$types';

/**
 * Pagina di una stampa (`/card/<set>/<numero>` più `/<lingua>` se non inglese). Senza lingua vale `en`;
 * una combinazione inesistente è un 404. Con l'indice ancora in caricamento la pagina mostra lo stato
 * "Dati in caricamento" (200 ma `no-store`, come i risultati: `load` non può cambiare lo status senza lanciare).
 * Le stampe nella tabella sono al massimo 100 (la mostrata per prima). `origin` è la base degli URL assoluti dei metadati: `PUBLIC_SITE_URL` o, se manca, quella della richiesta.
 */
export const load: PageServerLoad = async ({ params, url, setHeaders }) => {
	const index = getIndex();
	if (!index) {
		setHeaders({ 'cache-control': 'no-store' });
		return { state: 'loading' as const };
	}
	const detail = await getCardByPrinting(db, index, params.set, params.number, params.lang ?? 'en');
	if (!detail) error(404, 'Not found');
	// Le stampe viaggiano ridotte alle righe della tabella: per le carte molto ristampate sarebbero megabyte.
	const { printings, ...card } = detail;
	return {
		state: 'ok' as const,
		detail: card,
		printings: printingRows(printings, detail.printing.id),
		origin: PUBLIC_SITE_URL ?? url.origin
	};
};
