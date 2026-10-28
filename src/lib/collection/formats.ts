/**
 * Reading the files of other apps (spec fase 4 §7.3): CSV with a header, recognized by the names of its
 * columns (in any order, with each app's aliases); CSV without a header (`quantity,name`); and text lists
 * (`4 Lightning Bolt (M10) 146 *F*`). Only reading: cards are matched on the server.
 */
import { parseDeckText } from '#lib/deck/text-import.ts';
import type { Board } from '#lib/deck/types.ts';
import { parseCsv } from './csv.ts';
import type { CollectionRowInput, Condition, FileFormat, Finish, RowError } from './types.ts';

type Field =
	| 'quantity'
	| 'name'
	| 'scryfallId'
	| 'setCode'
	| 'setName'
	| 'edition'
	| 'cn'
	| 'finish'
	| 'lang'
	| 'condition'
	| 'section';

/** Column names, lowercase and without spaces or punctuation, of each field. */
const ALIASES: Record<Field, readonly string[]> = {
	quantity: ['quantity', 'count', 'qty', 'amount'],
	name: ['name', 'cardname'],
	scryfallId: ['scryfallid', 'scryfalluuid', 'scryfallcardid'],
	setCode: ['setcode', 'editioncode', 'set'],
	setName: ['setname', 'editionname'],
	// Moxfield writes the set code here, Deckbox the set name: decided row by row from the value
	edition: ['edition'],
	cn: ['collectornumber', 'cardnumber', 'number', 'collectorsnumber', 'cn'],
	finish: ['foil', 'finish', 'printing'],
	lang: ['language', 'lang'],
	condition: ['condition'],
	section: ['section', 'board']
};

const key = (column: string) => column.toLowerCase().replace(/[^a-z0-9]/g, '');

function columnsOf(header: string[]): Partial<Record<Field, number>> {
	const columns: Partial<Record<Field, number>> = {};
	header.forEach((name, i) => {
		const k = key(name);
		for (const [field, aliases] of Object.entries(ALIASES) as Array<[Field, readonly string[]]>)
			if (aliases.includes(k) && columns[field] === undefined) columns[field] = i;
	});
	return columns;
}

const TAPPED_HEADER = 'quantity,name,setcode,collectornumber,finish,language,condition,scryfallid';

/** The app a header looks like; only for the preview. */
function formatOf(header: string[]): FileFormat {
	const keys = new Set(header.map(key));
	const has = (...names: string[]) => names.every((n) => keys.has(n));
	if (header.map(key).join(',') === TAPPED_HEADER) return 'tapped';
	if (has('manaboxid') || has('purchasepricecurrency')) return 'manabox';
	if (has('foldername', 'cardname')) return 'dragonshield';
	if (has('tradelistcount', 'collectornumber', 'edition')) return 'moxfield';
	if (has('tradelistcount', 'cardnumber') || (keys.size === 3 && has('count', 'name', 'section')))
		return 'deckbox';
	if (has('editioncode') || (has('finish', 'scryfallid') && has('quantity'))) return 'archidekt';
	return 'generic';
}

// --- values -------------------------------------------------------------------------------------

const LANGUAGES: Record<string, string> = {};
for (const [code, names] of Object.entries({
	en: ['en', 'eng', 'english', 'inglese'],
	it: ['it', 'ita', 'italian', 'italiano'],
	fr: ['fr', 'fra', 'french', 'francais', 'francese'],
	de: ['de', 'deu', 'ger', 'german', 'deutsch', 'tedesco'],
	es: ['es', 'spa', 'sp', 'spanish', 'espanol', 'spagnolo'],
	pt: ['pt', 'por', 'portuguese', 'portuguesebrazil', 'ptbr', 'portugues', 'portoghese'],
	ja: ['ja', 'jp', 'jpn', 'japanese', 'giapponese'],
	ko: ['ko', 'kr', 'kor', 'korean', 'coreano'],
	ru: ['ru', 'rus', 'russian', 'russo'],
	zhs: [
		'zhs',
		'zhcn',
		'cs',
		'chinesesimplified',
		'simplifiedchinese',
		'chinese',
		'cinesesemplificato'
	],
	zht: ['zht', 'zhtw', 'ct', 'chinesetraditional', 'traditionalchinese', 'cinesetradizionale'],
	he: ['he', 'hebrew'],
	la: ['la', 'latin'],
	grc: ['grc', 'ancientgreek'],
	ar: ['ar', 'arabic'],
	sa: ['sa', 'sanskrit'],
	ph: ['ph', 'phyrexian']
}))
	for (const name of names) LANGUAGES[name] = code;

const CONDITION_NAMES: Record<string, Condition> = {
	m: 'M',
	mint: 'M',
	nm: 'NM',
	nearmint: 'NM',
	ex: 'SP',
	excellent: 'SP',
	sp: 'SP',
	slightlyplayed: 'SP',
	lp: 'SP',
	lightlyplayed: 'SP',
	lightplayed: 'SP',
	good: 'SP',
	goodlightlyplayed: 'SP',
	gd: 'SP',
	mp: 'MP',
	moderatelyplayed: 'MP',
	played: 'MP',
	pl: 'PL',
	hp: 'PL',
	heavilyplayed: 'PL',
	po: 'PO',
	poor: 'PO',
	d: 'PO',
	dmg: 'PO',
	damaged: 'PO'
};

const FINISH_NAMES: Record<string, Finish> = {
	'': 'nonfoil',
	normal: 'nonfoil',
	nonfoil: 'nonfoil',
	no: 'nonfoil',
	false: 'nonfoil',
	'0': 'nonfoil',
	n: 'nonfoil',
	foil: 'foil',
	yes: 'foil',
	true: 'foil',
	'1': 'foil',
	y: 'foil',
	f: 'foil',
	etched: 'etched',
	etchedfoil: 'etched',
	e: 'etched'
};

const BOARD_NAMES: Record<string, Board> = {
	main: 'main',
	mainboard: 'main',
	deck: 'main',
	side: 'side',
	sideboard: 'side',
	companion: 'side',
	maybe: 'maybe',
	maybeboard: 'maybe',
	considering: 'maybe',
	commander: 'commander',
	commanders: 'commander'
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SET_CODE_RE = /^[a-z0-9]{2,6}$/i;

function value<T>(
	raw: string,
	names: Record<string, T>,
	fallback: T
): { value: T; known: boolean } {
	const k = key(raw);
	if (k === '') return { value: fallback, known: true };
	return k in names ? { value: names[k], known: true } : { value: fallback, known: false };
}

function quantityOf(raw: string): number | null {
	const q = Number(raw.trim());
	return Number.isInteger(q) && q >= 1 && q <= 9999 ? q : null;
}

// --- reading --------------------------------------------------------------------------------------

export type FileResult =
	| { ok: true; format: FileFormat; rows: CollectionRowInput[]; errors: RowError[] }
	/** A CSV whose header has neither a quantity with a name nor a Scryfall ID. */
	| { ok: false; columns: string[] };

function fromCsvRows(
	format: FileFormat,
	columns: Partial<Record<Field, number>>,
	rows: string[][],
	lines: number[]
): FileResult {
	const out: CollectionRowInput[] = [];
	const errors: RowError[] = [];
	rows.forEach((row, i) => {
		const line = lines[i];
		const get = (field: Field) => (columns[field] === undefined ? '' : row[columns[field]!].trim());
		const raw = row.join(',');
		const quantity = quantityOf(get('quantity') || '1');
		if (quantity === null) return errors.push({ line, raw, code: 'quantity' });
		const scryfallId = UUID_RE.test(get('scryfallId'))
			? get('scryfallId').toLowerCase()
			: undefined;
		const name = get('name') || undefined;
		if (!name && !scryfallId) return errors.push({ line, raw, code: 'no-card' });
		const edition = get('edition');
		const setCode = (get('setCode') || (SET_CODE_RE.test(edition) ? edition : '')).toLowerCase();
		const setName = get('setName') || (edition && !SET_CODE_RE.test(edition) ? edition : '');
		const finish = value(get('finish'), FINISH_NAMES, 'nonfoil' as Finish);
		const lang = value(get('lang'), LANGUAGES, 'en');
		const condition = value(get('condition'), CONDITION_NAMES, 'NM' as Condition);
		const board = value(get('section'), BOARD_NAMES, 'main' as Board);
		out.push({
			line,
			quantity,
			...(name ? { name } : {}),
			...(scryfallId ? { scryfallId } : {}),
			...(setCode ? { setCode } : {}),
			...(setName ? { setName } : {}),
			...(get('cn') ? { cn: get('cn') } : {}),
			finish: finish.value,
			lang: lang.value,
			condition: condition.value,
			...(columns.section !== undefined ? { board: board.value } : {}),
			warnings: [
				...(lang.known ? [] : (['lang'] as const)),
				...(condition.known ? [] : (['condition'] as const)),
				...(finish.known ? [] : (['finish'] as const))
			]
		});
	});
	return { ok: true, format, rows: out, errors };
}

/** Text lists, as the deck import reads them: English, Near Mint, finish from `*F*`/`*E*`. */
function fromText(text: string): FileResult {
	const { lines, errors } = parseDeckText(text);
	return {
		ok: true,
		format: 'text',
		rows: lines.map((l) => ({
			line: l.line,
			quantity: l.quantity,
			name: l.name,
			...(l.set ? { setCode: l.set } : {}),
			...(l.cn ? { cn: l.cn } : {}),
			finish: l.finish ?? 'nonfoil',
			lang: 'en',
			condition: 'NM',
			board: l.board,
			warnings: []
		})),
		errors: errors.map((e) => ({ line: e.line, raw: e.raw, code: e.code }))
	};
}

/** A first row that is already a card: an integer, then a name (not a number). */
const looksHeaderless = (row: string[]) =>
	row.length >= 2 && /^\d+$/.test(row[0].trim()) && /\D/.test(row[1]) && row[1].trim() !== '';

/**
 * Reads an imported file. CSV with a known header first, then CSV without a header (every row
 * `quantity,name`), then a text list.
 */
export function readCollectionFile(text: string): FileResult {
	const csv = parseCsv(text);
	if (csv.header.length === 0) return { ok: true, format: 'text', rows: [], errors: [] };
	const columns = columnsOf(csv.header);
	const hasCard = columns.name !== undefined || columns.scryfallId !== undefined;
	if (hasCard && (columns.quantity !== undefined || columns.scryfallId !== undefined))
		return fromCsvRows(formatOf(csv.header), columns, csv.rows, csv.lines);
	if (looksHeaderless(csv.header) && csv.rows.every((r) => looksHeaderless(r) || r.length < 2)) {
		const firstLine = (csv.lines[0] ?? 2) - 1;
		return fromCsvRows(
			'headerless',
			{ quantity: 0, name: 1 },
			[csv.header, ...csv.rows],
			[firstLine, ...csv.lines]
		);
	}
	// A header of several columns, none starting with a number, is a CSV we do not know: say which columns
	// we expected instead of reading every line as a card name. A text list starts with a quantity
	// ("1 Jace, the Mind Sculptor") or with a single word ("Deck", "Commander").
	if (csv.header.length > 1 && csv.header.every((h) => !/^\d/.test(h)) && csv.rows.length > 0)
		return { ok: false, columns: csv.header };
	return fromText(text);
}
