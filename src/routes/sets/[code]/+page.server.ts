import { error } from '@sveltejs/kit';
import { db } from '#lib/server/db/index.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import { ownedOnPage } from '#lib/server/pages/owned.ts';
import { loadResults } from '#lib/server/pages/results.ts';
import { getSetByCode } from '#lib/server/pages/sets.ts';
import type { PageServerLoad } from './$types';

/**
 * Un'espansione: l'intestazione dal database e, sotto, la pagina dei risultati per `s:<codice> order:set`
 * (paginazione con `?page=`, vista con `?view=`). Un codice inesistente è un 404; con l'indice ancora
 * in caricamento la pagina mostra "Dati in caricamento" (200 ma `no-store`, come la ricerca).
 */
export const load: PageServerLoad = async ({ params, url, setHeaders, locals }) => {
	const set = await getSetByCode(db, params.code);
	if (!set) error(404, 'Not found');
	const query = new URLSearchParams({ q: `s:${set.code} order:set` });
	for (const key of ['page', 'view']) {
		const value = url.searchParams.get(key);
		if (value !== null) query.set(key, value);
	}
	const results = loadResults(getIndex(), query);
	if (results.state === 'loading') setHeaders({ 'cache-control': 'no-store' });
	const owned = await ownedOnPage(db, locals.user, results.state === 'ok' ? results.results : []);
	return { set, results, owned };
};
