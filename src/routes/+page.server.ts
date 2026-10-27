import { redirect } from '@sveltejs/kit';
import { pickLocale } from '#lib/ui/locale.ts';
import type { PageServerLoad } from './$types';

/**
 * Le pagine vivono sotto /it e /en (il `reroute` di Paraglide le mappa su questi file).
 * `/` senza prefisso non ha contenuto: reindirizza alla lingua preferita.
 */
export const load: PageServerLoad = ({ url, request }) => {
	if (url.pathname === '/') {
		redirect(302, `/${pickLocale(request.headers.get('accept-language'))}`);
	}
};
