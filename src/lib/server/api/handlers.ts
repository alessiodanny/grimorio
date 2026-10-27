import type { Db } from '../db/client.ts';
import type { SearchIndex } from '../index/build.ts';
import { getCardDetail } from '../pages/card.ts';
import { autocomplete } from '../search/autocomplete.ts';
import { search } from '../search/search.ts';

export interface ApiResult {
	status: number;
	body: unknown;
	headers?: Record<string, string>;
}

const LOADING: ApiResult = { status: 503, body: { error: { message: 'Dati in caricamento' } } };

/** `page` intero ≥ 1; qualsiasi altro valore diventa 1. */
function parsePage(raw: string | null): number {
	if (raw === null || !/^\d+$/.test(raw)) return 1;
	const page = Number(raw);
	return Number.isSafeInteger(page) && page >= 1 ? page : 1;
}

export function searchApi(index: SearchIndex | null, params: URLSearchParams): ApiResult {
	if (!index) return LOADING;
	const result = search(index, params.get('q') ?? '', { page: parsePage(params.get('page')) });
	if (!result.ok) return { status: 400, body: { error: result.error } };
	const { total, page, hasMore, tookMs, warnings, results, suggestions } = result;
	return { status: 200, body: { total, page, hasMore, tookMs, warnings, results, suggestions } };
}

export async function cardApi(index: SearchIndex | null, db: Db, id: string): Promise<ApiResult> {
	if (!index) return LOADING;
	const detail = await getCardDetail(db, index, id);
	if (!detail) return { status: 404, body: { error: { message: 'Carta non trovata' } } };
	return { status: 200, body: detail };
}

export function autocompleteApi(index: SearchIndex | null, params: URLSearchParams): ApiResult {
	if (!index) return LOADING;
	return { status: 200, body: autocomplete(index, params.get('q') ?? '') };
}
