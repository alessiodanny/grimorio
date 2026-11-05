import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { localized } from './localized.ts';
import { searchPath } from './syntax.ts';

/** Apre i risultati di `q` (o la pagina di ricerca vuota) nella lingua attuale: home e barra in alto. */
export function goToSearch(q: string): Promise<void> {
	return goto(resolve(localized(q ? searchPath(q) : '/search')));
}
