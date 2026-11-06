import { fail } from '@sveltejs/kit';
import { parse } from '#lib/query/parser.ts';
import { SEARCH_LIMITS } from '#lib/searches/limits.ts';
import { requireUser } from '#lib/server/auth/guard.ts';
import { db } from '#lib/server/db/index.ts';
import { saveSearch } from '#lib/server/searches/repo.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import { nlService } from '#lib/server/nl/instance.ts';
import { nlBanner } from '#lib/server/pages/nl-banner.ts';
import { ownedOnPage } from '#lib/server/pages/owned.ts';
import { loadResults } from '#lib/server/pages/results.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import type { Actions, PageServerLoad } from './$types';

/**
 * Risultati di ricerca, chiamando `search()` direttamente. Con l'indice ancora in caricamento
 * la pagina mostra lo stato "Dati in caricamento": `load` non può cambiare lo status HTTP senza
 * lanciare un errore, quindi la risposta resta 200 (come `/api/search` darebbe 503) ma con
 * `Cache-Control: no-store`, perché nessuna cache conservi la pagina vuota.
 */
export const load: PageServerLoad = async ({ url, setHeaders, locals }) => {
	const data = loadResults(getIndex(), url.searchParams);
	if (data.state === 'loading') setHeaders({ 'cache-control': 'no-store' });
	// frase in linguaggio naturale da cui viene `q` (fase 3): non cambia la ricerca
	const ai = url.searchParams.get('ai')?.trim().slice(0, 300) || null;
	const banner = await nlBanner(nlService(), ai, getLocale(), url.searchParams.get('q') ?? '');
	// fase 4: le copie possedute delle carte della pagina, solo per chi è entrato
	const owned = await ownedOnPage(db, locals.user, data.state === 'ok' ? data.results : []);
	return { ...data, ai, banner, owned };
};

export const actions: Actions = {
	/**
	 * «Salva ricerca» (fase 10 §9): the syntax of the page (`q`, already translated from natural
	 * language), with a name of up to 60 characters; an empty name is the search itself.
	 */
	save: async ({ locals, url, request }) => {
		const user = requireUser(locals, url);
		const form = await request.formData();
		const query = String(form.get('q') ?? '').trim();
		const typed = String(form.get('name') ?? '').trim();
		const parsed = parse(query);
		if (
			query === '' ||
			query.length > SEARCH_LIMITS.queryLength ||
			!parsed.ok ||
			parsed.ast === null
		)
			return fail(400, { save: 'invalid' as const });
		if (typed.length > SEARCH_LIMITS.nameLength) return fail(400, { save: 'name' as const });
		const name = typed || query.slice(0, SEARCH_LIMITS.nameLength).trim();
		const today = new Date().toISOString().slice(0, 10);
		const saved = await saveSearch(db, user.id, { name, query }, today);
		if (saved.result === 'limit')
			return fail(422, { save: 'limit' as const, max: SEARCH_LIMITS.perUser });
		return { save: 'ok' as const, id: saved.id };
	}
};
