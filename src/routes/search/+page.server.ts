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
	// frase in linguaggio naturale da cui viene `q` (fase 3): non cambia la ricerca
	const ai = url.searchParams.get('ai')?.trim().slice(0, 300) || null;
	return { ...data, ai };
};
