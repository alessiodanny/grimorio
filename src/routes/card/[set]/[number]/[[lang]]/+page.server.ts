import { error } from '@sveltejs/kit';
import { CARDMARKET_AFFILIATE_PARAMS, CARDTRADER_AFFILIATE_PARAMS } from '$app/env/private';
import { PUBLIC_SITE_URL } from '$app/env/public';
import { itemsOfOracle } from '#lib/server/collection/repo.ts';
import { db } from '#lib/server/db/index.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import { getCardByPrinting, getPrintingPrices } from '#lib/server/pages/card.ts';
import { getPriceHistory } from '#lib/server/pages/price-history.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { shopLinks } from '#lib/server/prices/links.ts';
import { printingRows } from '#lib/ui/card-page.ts';
import type { PageServerLoad } from './$types';

/**
 * Pagina di una stampa (`/card/<set>/<numero>` più `/<lingua>` se non inglese). Senza lingua vale `en`;
 * una combinazione inesistente è un 404. Con l'indice ancora in caricamento la pagina mostra lo stato
 * "Dati in caricamento" (200 ma `no-store`, come i risultati: `load` non può cambiare lo status senza lanciare).
 * Le stampe nella tabella sono al massimo 100 (la mostrata per prima). `origin` è la base degli URL assoluti dei metadati: `PUBLIC_SITE_URL` o, se manca, quella della richiesta.
 */
export const load: PageServerLoad = async ({ params, url, setHeaders, locals }) => {
	const index = getIndex();
	if (!index) {
		setHeaders({ 'cache-control': 'no-store' });
		return { state: 'loading' as const };
	}
	const detail = await getCardByPrinting(db, index, params.set, params.number, params.lang ?? 'en');
	if (!detail) error(404, 'Not found');
	const [prices, history] = await Promise.all([
		getPrintingPrices(db, detail.printing),
		getPriceHistory(db, detail.printing)
	]);
	// Le stampe viaggiano ridotte alle righe della tabella: per le carte molto ristampate sarebbero megabyte.
	const { printings, ...card } = detail;
	return {
		state: 'ok' as const,
		detail: card,
		printings: printingRows(printings, detail.printing.id),
		prices,
		history,
		shop: shopLinks(
			{
				cardmarketId: detail.printing.cardmarketId,
				blueprintId: prices.cardtrader?.blueprintId ?? null,
				name: detail.name
			},
			getLocale(),
			{ cardmarket: CARDMARKET_AFFILIATE_PARAMS, cardtrader: CARDTRADER_AFFILIATE_PARAMS }
		),
		origin: PUBLIC_SITE_URL ?? url.origin,
		// fase 4: le copie di chi è entrato, di questa stampa e delle altre; mai di altri utenti
		collection: locals.user
			? await collectionOf(locals.user.id, detail.oracleId, detail.printing.id)
			: null
	};
};

async function collectionOf(userId: string, oracleId: string, printingId: string) {
	const items = await itemsOfOracle(db, userId, oracleId);
	return {
		here: items
			.filter((i) => i.printingId === printingId)
			.map(({ finish, lang, condition, quantity }) => ({ finish, lang, condition, quantity })),
		otherCopies: items
			.filter((i) => i.printingId !== printingId)
			.reduce((n, i) => n + i.quantity, 0)
	};
}
