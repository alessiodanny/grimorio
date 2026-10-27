import { getIndex } from '#lib/server/index/holder.ts';
import { loadResults } from '#lib/server/pages/results.ts';
import type { PageServerLoad } from './$types';

/**
 * Risultati di ricerca, chiamando `search()` direttamente. Con l'indice ancora in caricamento
 * la pagina mostra lo stato "Dati in caricamento": `load` non può cambiare lo status HTTP senza
 * lanciare un errore, quindi la risposta resta 200 (come `/api/search` darebbe 503) ma con
 * `Cache-Control: no-store`, perché nessuna cache conservi la pagina vuota.
 */
export const load: PageServerLoad = ({ url, setHeaders }) => {
	const data = loadResults(getIndex(), url.searchParams);
	if (data.state === 'loading') setHeaders({ 'cache-control': 'no-store' });
	return data;
};
