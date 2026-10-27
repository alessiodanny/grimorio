import { VIEWS, type View } from '#lib/ui/keyboard.ts';
import type { ResultsData } from '#lib/ui/results.ts';
import { composeQuery, parsePage } from '../api/handlers.ts';
import type { SearchIndex } from '../index/build.ts';
import { search } from '../search/search.ts';
import { buildPreview } from './preview.ts';

const parseView = (raw: string | null): View | null => VIEWS.find((view) => view === raw) ?? null;

/** Dati della pagina risultati (spec §7.1) dai parametri dell'URL: `q`, `order`, `dir`, `unique`, `page`, `view`. */
export function loadResults(index: SearchIndex | null, params: URLSearchParams): ResultsData {
	const q = params.get('q') ?? '';
	const page = parsePage(params.get('page'));
	const view = parseView(params.get('view'));
	if (!index) return { state: 'loading', q, page, view };
	if (q.trim() === '') return { state: 'empty', q, page, view };

	const result = search(index, composeQuery(params), { page });
	if (!result.ok) return { state: 'error', q, page, view, error: result.error };

	const { total, hasMore, tookMs, warnings, suggestions } = result;
	const results = result.results.map((item) => {
		const card = index.byOracleId.get(item.oracleId);
		if (!card) throw new Error(`carta ${item.oracleId} assente dall'indice`);
		return { ...item, preview: buildPreview(card, item.lang) };
	});
	return { state: 'ok', q, page, view, total, hasMore, tookMs, warnings, suggestions, results };
}
