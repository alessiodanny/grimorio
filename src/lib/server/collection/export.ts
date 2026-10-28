/**
 * The collection as CSV (spec fase 4 §7.3): our columns (with the Scryfall ID, which every app reads) or
 * Moxfield's import columns. Reading our export back gives the same collection.
 */
import type { Condition } from '#lib/collection/types.ts';
import type { SearchIndex } from '../index/build.ts';
import type { CollectionItemRow } from './repo.ts';

export type CollectionExportFormat = 'tapped' | 'moxfield';
export const COLLECTION_EXPORT_FORMATS: readonly CollectionExportFormat[] = ['tapped', 'moxfield'];

const cell = (value: string | number) => {
	const text = String(value);
	return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
const line = (cells: Array<string | number>) => cells.map(cell).join(',');

const MOXFIELD_CONDITIONS: Record<Condition, string> = {
	M: 'Mint',
	NM: 'Near Mint',
	SP: 'Lightly Played',
	MP: 'Moderately Played',
	PL: 'Heavily Played',
	PO: 'Damaged'
};
const LANGUAGE_NAMES: Record<string, string> = {
	en: 'English',
	it: 'Italian',
	fr: 'French',
	de: 'German',
	es: 'Spanish',
	pt: 'Portuguese',
	ja: 'Japanese',
	ko: 'Korean',
	ru: 'Russian',
	zhs: 'Chinese Simplified',
	zht: 'Chinese Traditional',
	he: 'Hebrew',
	la: 'Latin',
	grc: 'Ancient Greek',
	ar: 'Arabic',
	sa: 'Sanskrit',
	ph: 'Phyrexian'
};

function printingOf(index: SearchIndex, item: CollectionItemRow) {
	return index.byOracleId.get(item.oracleId)?.printings.find((p) => p.id === item.printingId);
}

export function exportCollection(
	format: CollectionExportFormat,
	index: SearchIndex,
	items: CollectionItemRow[]
): string {
	if (format === 'tapped') {
		const rows = items.map((item) => {
			const p = printingOf(index, item);
			return line([
				item.quantity,
				item.cardName,
				p?.set ?? '',
				p?.cn ?? '',
				item.finish,
				item.lang,
				item.condition,
				item.printingId
			]);
		});
		return (
			[
				'Quantity,Name,Set code,Collector number,Finish,Language,Condition,Scryfall ID',
				...rows
			].join('\n') + '\n'
		);
	}
	const rows = items.map((item) => {
		const p = printingOf(index, item);
		return line([
			item.quantity,
			0,
			item.cardName,
			p?.set ?? '',
			MOXFIELD_CONDITIONS[item.condition],
			LANGUAGE_NAMES[item.lang] ?? 'English',
			item.finish === 'nonfoil' ? '' : item.finish,
			'',
			item.updatedAt.toISOString().slice(0, 19).replace('T', ' '),
			p?.cn ?? '',
			'False',
			'False',
			''
		]);
	});
	return (
		[
			'Count,Tradelist Count,Name,Edition,Condition,Language,Foil,Tags,Last Modified,Collector Number,Alter,Proxy,Purchase Price',
			...rows
		].join('\n') + '\n'
	);
}
