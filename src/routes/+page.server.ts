import { redirect } from '@sveltejs/kit';
import { getIndex } from '#lib/server/index/holder.ts';
import { db } from '#lib/server/db/index.ts';
import { communityDecks, readCommunityFilters } from '#lib/server/pages/community.ts';
import { homeShortcuts, pickRandomCard } from '#lib/server/pages/home.ts';
import { pickLocale } from '#lib/ui/locale.ts';
import type { PageServerLoad } from './$types';

/**
 * Le pagine vivono sotto /it e /en (il `reroute` di Paraglide le mappa su questi file).
 * `/` senza prefisso non ha contenuto: reindirizza alla lingua preferita; `/it` e `/en` sono la home.
 * La carta casuale è scelta a ogni richiesta, quindi la risposta non si conserva in cache. Con l'indice
 * ancora in caricamento la home c'è lo stesso (la ricerca funziona appena l'indice è pronto), senza carta.
 */
export const load: PageServerLoad = async ({ url, request, setHeaders, locals }) => {
	if (url.pathname === '/') {
		redirect(302, `/${pickLocale(request.headers.get('accept-language'))}`);
	}
	setHeaders({ 'cache-control': 'no-store' });
	const index = getIndex();
	// fase 4: per chi è entrato, gli ultimi deck e la collezione in breve
	const shortcuts = locals.user ? await homeShortcuts(db, index, locals.user.id) : null;
	if (!index) return { loading: true as const, card: null, shortcuts, community: [] };
	// fase 12: gli ultimi deck pubblici
	const { items: community } = await communityDecks(
		db,
		index,
		readCommunityFilters(new URLSearchParams()),
		3
	);
	return { loading: false as const, card: pickRandomCard(index), shortcuts, community };
};
