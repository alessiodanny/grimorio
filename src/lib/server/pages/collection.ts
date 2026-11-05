/**
 * Data of the collection page (spec fase 4 §7.1): the rows the user owns, filtered with the query syntax
 * of phase 1 (on the card and on the printing of each row), sorted and paged, with the totals.
 */
import { compileQuery, type Warning } from '#lib/query/compile.ts';
import type { ParseError } from '#lib/query/ast.ts';
import { parse } from '#lib/query/parser.ts';
import { cardPath } from '#lib/ui/results.ts';
import type { CollectionItemRow } from '../collection/repo.ts';
import {
	collectionTotals,
	itemValue,
	type CollectionTotals,
	type ItemValue
} from '../collection/value.ts';
import type { SearchIndex } from '../index/build.ts';

export const COLLECTION_PAGE_SIZE = 100;
/** Until this day the page says why the Cardmarket total changed (fase 10 §5: trend instead of low). */
export const VALUE_NOTICE_UNTIL = '2027-01-31';
export type CollectionSort = 'name' | 'set' | 'value' | 'date';
export const COLLECTION_SORTS: readonly CollectionSort[] = ['name', 'set', 'value', 'date'];

export interface CollectionRowView {
	oracleId: string;
	printingId: string;
	name: string;
	set: string;
	cn: string;
	lang: string;
	finish: CollectionItemRow['finish'];
	condition: CollectionItemRow['condition'];
	quantity: number;
	image: string | null;
	/** Price of one copy. */
	cm: number | null;
	ct: number | null;
	/** 30-day trend of `cm` (fase 10 §4). */
	trend: ItemValue['trend'];
	/** Card page (not localized), or null when the card is gone. */
	path: string | null;
}

export interface CollectionPage {
	q: string;
	sort: CollectionSort;
	page: number;
	/** Totals of the whole collection, whatever the filter. */
	totals: CollectionTotals;
	/** Rows matching the filter. */
	total: number;
	hasMore: boolean;
	rows: CollectionRowView[];
	error: ParseError | null;
	warnings: Warning[];
	/** Say why the Cardmarket total changed (until VALUE_NOTICE_UNTIL). */
	valueNotice: boolean;
}

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

export function collectionPage(
	index: SearchIndex,
	items: CollectionItemRow[],
	params: URLSearchParams,
	today = new Date().toISOString().slice(0, 10)
): CollectionPage {
	const q = (params.get('q') ?? '').trim();
	const sortParam = params.get('sort') as CollectionSort;
	const sort = COLLECTION_SORTS.includes(sortParam) ? sortParam : 'name';
	const pageParam = Number(params.get('page'));
	const page = Number.isInteger(pageParam) && pageParam >= 1 ? pageParam : 1;
	const base = {
		q,
		sort,
		page,
		totals: collectionTotals(index, items),
		warnings: [] as Warning[],
		valueNotice: today <= VALUE_NOTICE_UNTIL
	};

	let predicate: ((row: CollectionRowView, item: CollectionItemRow) => boolean) | null = null;
	let warnings: Warning[] = [];
	if (q) {
		const parsed = parse(q);
		if (!parsed.ok) return { ...base, total: 0, hasMore: false, rows: [], error: parsed.error };
		const compiled = compileQuery(parsed.ast);
		warnings = compiled.warnings;
		const { query } = compiled;
		if (!query.isEmpty)
			predicate = (_row, item) => {
				const card = index.byOracleId.get(item.oracleId);
				const printing = card?.printings.find((p) => p.id === item.printingId);
				if (!card) return false;
				return query.printingLevel && printing
					? query.predicate(card, printing)
					: query.predicate(card);
			};
	}

	const views: CollectionRowView[] = [];
	for (const item of items) {
		const card = index.byOracleId.get(item.oracleId);
		const printing = card?.printings.find((p) => p.id === item.printingId);
		const value = itemValue(index, item);
		const view: CollectionRowView = {
			oracleId: item.oracleId,
			printingId: item.printingId,
			name: card?.name ?? item.cardName,
			set: printing?.set ?? '',
			cn: printing?.cn ?? '',
			lang: item.lang,
			finish: item.finish,
			condition: item.condition,
			quantity: item.quantity,
			image: printing?.image?.normal ?? null,
			cm: value.cm,
			ct: value.ct,
			trend: value.trend,
			path: printing ? cardPath(printing) : null
		};
		if (!predicate || predicate(view, item)) views.push(view);
	}

	const added = new Map(
		items.map((i) => [i.printingId + i.finish + i.lang + i.condition, i.addedAt.getTime()])
	);
	const compare: Record<CollectionSort, (a: CollectionRowView, b: CollectionRowView) => number> = {
		name: (a, b) => collator.compare(a.name, b.name) || collator.compare(a.set, b.set),
		set: (a, b) => collator.compare(a.set, b.set) || collator.compare(a.cn, b.cn),
		value: (a, b) =>
			(b.cm ?? -1) * b.quantity - (a.cm ?? -1) * a.quantity || collator.compare(a.name, b.name),
		date: (a, b) =>
			(added.get(b.printingId + b.finish + b.lang + b.condition) ?? 0) -
				(added.get(a.printingId + a.finish + a.lang + a.condition) ?? 0) ||
			collator.compare(a.name, b.name)
	};
	views.sort(compare[sort]);
	const start = (page - 1) * COLLECTION_PAGE_SIZE;
	return {
		...base,
		warnings,
		total: views.length,
		hasMore: start + COLLECTION_PAGE_SIZE < views.length,
		rows: views.slice(start, start + COLLECTION_PAGE_SIZE),
		error: null
	};
}
