import { and, eq, getTableColumns, inArray, sql } from 'drizzle-orm';
import { directionOf, type PriceTrend, type TrendSource } from '../../prices/history.ts';
import type { CardFace, IndexedCard, IndexedPrinting, Localized } from '../../query/types.ts';
import { maskFromLetters } from '../../query/colors.ts';
import { addGrams, GRAM_WORDS } from '../../query/grams.ts';
import { normalize } from '../../query/normalize.ts';
import type { Db } from '../db/client.ts';
import {
	cardmarketPricesCurrent,
	cardtraderPricesCurrent,
	oracleCards,
	priceSnapshots,
	priceTrends,
	printings,
	sets,
	type FaceImageUris,
	type OracleCardRow,
	type PrintingRow
} from '../db/schema.ts';
import { credibleLow, lowReferences, type CardmarketPrice } from '../prices/cardmarket.ts';
import { buildTrigrams, type TrigramIndex } from './trigrams.ts';

/** Le colonne di `oracle_cards` che l'indice legge: non il JSON grezzo `data`, né `defense`. */
export type OracleInput = Omit<OracleCardRow, 'data' | 'defense'> & {
	/** `produced_mana` di Scryfall (fase 4: statistiche dei deck), letto da `data` in `loadIndex`. */
	producedMana?: string[] | null;
	/** Le fixture passano la riga intera: allora `produced_mana` si legge da qui. */
	data?: Record<string, unknown>;
};

const MANA_LETTERS = new Set(['W', 'U', 'B', 'R', 'G', 'C']);

/** Colori che la carta produce (W U B R G C), nell'ordine WUBRG. */
function producedManaOf(oracle: OracleInput): string[] {
	const raw = oracle.producedMana ?? oracle.data?.produced_mana;
	if (!Array.isArray(raw)) return [];
	const set = new Set(raw.filter((x): x is string => typeof x === 'string' && MANA_LETTERS.has(x)));
	return ['W', 'U', 'B', 'R', 'G', 'C'].filter((c) => set.has(c));
}

/** Le colonne di `printings` che l'indice legge (niente `data`, finiture, id di mercato, full art...). */
const PRINTING_COLUMNS = [
	'id',
	'oracleId',
	'setCode',
	'collectorNumber',
	'lang',
	'rarity',
	'releasedAt',
	'artist',
	'printedName',
	'printedTypeLine',
	'printedText',
	'promo',
	'digital',
	'highresImage',
	'promoTypes',
	'booster',
	'flavorName',
	'finishes'
] as const satisfies readonly (keyof PrintingRow)[];

/**
 * Una stampa per l'indice: delle immagini serve solo la dimensione `normal` di ogni faccia.
 * `setType` viene dalla tabella `sets` (assente se il set è sconosciuto).
 */
export type PrintingInput = Pick<PrintingRow, (typeof PRINTING_COLUMNS)[number]> & {
	imageUris: Pick<FaceImageUris, 'normal'>[] | null;
	setType?: string | null;
};
/** Prezzi in euro/dollari di una stampa; `cm` e `ct` vengono dai prezzi della fase 2. */
export type Price = {
	eur: number | null;
	usd: number | null;
	cm?: number | null;
	ct?: number | null;
	cmFoil?: number | null;
	ctFoil?: number | null;
	priceTrend?: PriceTrend | null;
	priceTrendFoil?: PriceTrend | null;
	trendPrice?: number | null;
	trendPriceFoil?: number | null;
	ctNonfoil?: number | null;
	trendPriceNonfoil?: number | null;
	cmProduct?: number | null;
};
export type PriceMap = Map<string, Price>;

export interface SearchIndex {
	cards: IndexedCard[];
	byOracleId: Map<string, IndexedCard>;
	/**
	 * La carta di ogni stampa, per `printingKey(set, numero, lingua)` (set e lingua in minuscolo): la
	 * pagina carta la trova senza scorrere l'indice. Vive e muore con l'indice.
	 */
	byPrinting: Map<string, IndexedCard>;
	trigrams: TrigramIndex;
	builtAt: Date;
}

/** Chiave di `SearchIndex.byPrinting`: set e lingua già in minuscolo, il numero com'è. */
export const printingKey = (set: string, cn: string, lang: string) => `${set}\n${cn}\n${lang}`;

const EXTRA_LAYOUTS = new Set([
	'token',
	'double_faced_token',
	'emblem',
	'art_series',
	'vanguard',
	'planar',
	'scheme'
]);
/** Sets whose cards Scryfall hides by default when they have no other printing. */
const HIDDEN_SET_TYPES = new Set(['memorabilia', 'token']);
/**
 * Set "funny" di carte regalate e mai vendute, che Scryfall nasconde: Heroes of the Realm (`phtr`,
 * `ph17`, `ph18`, ...), HasCon 2017, Happy Holidays. Nessun campo li distingue dai set funny venduti
 * (Unsanctioned, The List Unfinity, Ponies), che Scryfall invece mostra.
 */
const isGiveawaySet = (code: string) => /^(ph(tr|\d\d)|h17|hho)$/.test(code.toLowerCase());
const RARITY_RANK: Record<string, number> = {
	common: 0,
	uncommon: 1,
	rare: 2,
	mythic: 3,
	special: 4,
	bonus: 5
};
const UNKNOWN_RARITY_RANK = 4;
const MANA_SYMBOL_RE = /\{([^}]+)\}/g;

// Una faccia grezza come l'ha salvata Scryfall in `card_faces`; i campi si leggono con cautela.
interface RawFace {
	name?: string;
	mana_cost?: string;
	type_line?: string;
	oracle_text?: string;
	colors?: string[];
	power?: string;
	toughness?: string;
	loyalty?: string;
}

const rawFacesOf = (oracle: OracleInput): RawFace[] =>
	Array.isArray(oracle.cardFaces) && oracle.cardFaces.length > 0
		? (oracle.cardFaces as RawFace[])
		: [];

const REMINDER_RE = /\s*\([^()]*\)/g;

/** Testo cercabile: senza il testo di richiamo tra parentesi, come `o:` di Scryfall. */
function searchableText(text: string): string {
	return normalize(
		text
			.replace(REMINDER_RE, '')
			.replace(/[[\]]/g, '') // Cleave: "Search your library for a [basic land] card"
			.split('\n')
			.map((line) => line.trim())
			.filter(Boolean)
			.join('\n')
	);
}

const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function buildFaces(oracle: OracleInput, raw: RawFace[], cardColorMask: number): CardFace[] {
	const faces =
		raw.length > 0
			? raw.map((f, i) => ({
					name: f.name ?? '',
					manaCost: f.mana_cost ?? '',
					typeLine: f.type_line ?? '',
					text: f.oracle_text ?? '',
					// split cards and adventures carry their colors on the card only
					colorMask: f.colors ? maskFromLetters(f.colors) : cardColorMask,
					power: f.power ?? (i === 0 ? oracle.power : null),
					toughness: f.toughness ?? (i === 0 ? oracle.toughness : null),
					loyalty: f.loyalty ?? (i === 0 ? oracle.loyalty : null)
				}))
			: [
					{
						name: oracle.name,
						manaCost: oracle.manaCost ?? '',
						typeLine: oracle.typeLine,
						text: oracle.oracleText ?? '',
						colorMask: cardColorMask,
						power: oracle.power,
						toughness: oracle.toughness,
						loyalty: oracle.loyalty
					}
				];
	return faces.map((f) => ({
		...f,
		nameNorm: normalize(f.name),
		typeNorm: normalize(f.typeLine),
		textNorm: searchableText(f.text),
		manaSymbols: manaSymbolsOf(f.manaCost),
		power: numericStat(f.power),
		toughness: numericStat(f.toughness),
		loyalty: numericStat(f.loyalty)
	}));
}

function manaSymbolsOf(manaCost: string): Record<string, number> {
	const symbols: Record<string, number> = {};
	for (const [, inner] of manaCost.matchAll(MANA_SYMBOL_RE)) {
		const key = inner.toUpperCase();
		symbols[key] = (symbols[key] ?? 0) + 1;
	}
	return symbols;
}

/**
 * Valore numerico di power/toughness/loyalty: `*` e `X` contano come 0 (`1+*` come 1), `∞` come
 * Infinity (Scryfall), altrimenti non numerico → null.
 */
function numericStat(raw: string | null | undefined): number | null {
	if (raw == null || raw.trim() === '') return null;
	if (raw === '∞') return Infinity;
	const value = Number(raw);
	if (Number.isFinite(value)) return value;
	if (raw.includes('*') || raw.includes('X')) {
		const lead = parseFloat(raw);
		return Number.isFinite(lead) ? lead : 0;
	}
	return null;
}

/**
 * Artista normalizzato per `a:`. Con un soprannome tra virgolette (le carte Un: `Rebecca “Don't Mess
 * with Me” Guay`) aggiunge, su una riga a parte, il nome senza: `a:"rebecca guay"` la trova, come Scryfall.
 */
function artistNormOf(artist: string): string {
	const full = normalize(artist);
	const plain = artist.replace(/\s*[“"][^”"]*[”"]\s*/g, ' ').trim();
	return plain === artist ? full : `${full}\n${normalize(plain)}`;
}

/** Printings Scryfall ignores unless include:extras: playtest cards, memorabilia and token sets. */
const isHiddenPrinting = (p: PrintingInput) =>
	p.promoTypes.includes('playtest') || (!!p.setType && HIDDEN_SET_TYPES.has(p.setType));

function toIndexedPrinting(p: PrintingInput, price: Price | undefined): IndexedPrinting {
	const front = p.imageUris?.[0];
	const back = p.imageUris?.[1];
	return {
		id: p.id,
		set: p.setCode.toLowerCase(),
		cn: p.collectorNumber,
		lang: p.lang.toLowerCase(),
		rarityRank: RARITY_RANK[p.rarity] ?? UNKNOWN_RARITY_RANK,
		year: Number(p.releasedAt.slice(0, 4)),
		released: p.releasedAt,
		artistNorm: p.artist ? artistNormOf(p.artist) : null,
		eur: price?.eur ?? null,
		usd: price?.usd ?? null,
		cm: price?.cm ?? null,
		ct: price?.ct ?? null,
		cmFoil: price?.cmFoil ?? null,
		ctFoil: price?.ctFoil ?? null,
		priceTrend: price?.priceTrend ?? null,
		trendPrice: price?.trendPrice ?? null,
		trendPriceFoil: price?.trendPriceFoil ?? null,
		ctNonfoil: price?.ctNonfoil ?? null,
		trendPriceNonfoil: price?.trendPriceNonfoil ?? null,
		cmProduct: price?.cmProduct ?? null,
		priceTrendFoil: price?.priceTrendFoil ?? null,
		finishes: finishesOf(p.finishes),
		image: front ? { normal: front.normal, ...(back ? { back: back.normal } : {}) } : null,
		promo: p.promo,
		digital: p.digital,
		highres: p.highresImage,
		hidden: isHiddenPrinting(p)
	};
}

type FinishList = IndexedPrinting['finishes'];
const FINISH_ORDER = ['nonfoil', 'foil', 'etched'] as const;
/** One shared array per combination: ~100 000 printings, a handful of distinct lists. */
const finishLists = new Map<string, FinishList>();
function finishesOf(raw: readonly string[] | null | undefined): FinishList {
	const list = FINISH_ORDER.filter((f) => raw?.includes(f));
	const key = list.join(',');
	let shared = finishLists.get(key);
	if (!shared) finishLists.set(key, (shared = Object.freeze(list)));
	return shared;
}

const byNewest = (a: PrintingInput, b: PrintingInput) =>
	compareText(b.releasedAt, a.releasedAt) || compareText(a.id, b.id);

/** Una voce per lingua non inglese: la stampa più recente che ha un `printed_name`. */
function buildLocalized(sorted: PrintingInput[]): Localized[] {
	const byLang = new Map<string, Localized>();
	for (const p of sorted) {
		const lang = p.lang.toLowerCase();
		if (lang === 'en' || !p.printedName || byLang.has(lang)) continue;
		byLang.set(lang, {
			lang,
			name: p.printedName,
			nameNorm: normalize(p.printedName),
			typeNorm: normalize(p.printedTypeLine ?? ''),
			textNorm: searchableText(p.printedText ?? ''),
			typeLine: p.printedTypeLine,
			text: p.printedText
		});
	}
	return [...byLang.values()].sort((a, b) => compareText(a.lang, b.lang));
}

/**
 * Hidden unless include:extras, as on Scryfall: extra layouts, content warnings, cards that exist
 * only as playtest cards or only in memorabilia/token sets (front cards, oversized, Celebration),
 * and cards legal nowhere, never in boosters, only digital or only in funny giveaway sets.
 */
function isExtraCard(oracle: OracleInput, prints: PrintingInput[]): boolean {
	if (EXTRA_LAYOUTS.has(oracle.layout) || oracle.contentWarning) return true;
	if (prints.length === 0) return false;
	if (prints.every(isHiddenPrinting)) return true;
	// promotional cards nobody can play: Heroes of the Realm, Happy Holidays, Alchemy specializations
	const playable = Object.values(oracle.legalities).some((status) => status !== 'not_legal');
	return (
		!playable &&
		!prints.some((p) => p.booster) &&
		(prints.every((p) => p.digital) || prints.every((p) => isGiveawaySet(p.setCode)))
	);
}

/** Bitset dei trigrammi di nomi, tipi e testi localizzati: prefiltro di o:, t: e nome. */
function gramsOfLocalized(localized: Localized[]): Uint32Array | undefined {
	if (localized.length === 0) return undefined;
	const bits = new Uint32Array(GRAM_WORDS);
	for (const l of localized) {
		addGrams(bits, l.nameNorm);
		addGrams(bits, l.typeNorm);
		addGrams(bits, l.textNorm);
	}
	return bits;
}

function buildCard(oracle: OracleInput, prints: PrintingInput[], prices: PriceMap): IndexedCard {
	const rawFaces = rawFacesOf(oracle);
	const front = rawFaces[0];
	const colors = oracle.colors.length > 0 ? oracle.colors : rawFaces.flatMap((f) => f.colors ?? []);
	const colorMask = maskFromLetters(colors);
	const faces = buildFaces(oracle, rawFaces, colorMask);

	const sorted = [...prints].sort(byNewest);
	const localized = buildLocalized(sorted);
	const indexed = sorted.map((p) => toIndexedPrinting(p, prices.get(p.id)));
	const preferredAt = sorted.findIndex(
		(p) => p.lang.toLowerCase() === 'en' && !p.promo && !p.digital && p.highresImage
	);

	const manaCost =
		oracle.manaCost ??
		rawFaces
			.map((f) => f.mana_cost ?? '')
			.filter(Boolean)
			.join(' // ');
	const powerRaw = oracle.power ?? front?.power ?? null;
	const toughnessRaw = oracle.toughness ?? front?.toughness ?? null;
	const loyaltyRaw = oracle.loyalty ?? front?.loyalty ?? null;

	return {
		oracleId: oracle.oracleId,
		name: oracle.name,
		nameNorm: normalize(oracle.name),
		faces,
		typeNorm: faces.map((f) => f.typeNorm).join('\n'),
		textNorm: faces.map((f) => f.textNorm).join('\n'),
		manaCost,
		manaSymbols: manaSymbolsOf(manaCost),
		cmc: oracle.cmc,
		colorMask,
		identityMask: maskFromLetters(oracle.colorIdentity),
		power: numericStat(powerRaw),
		toughness: numericStat(toughnessRaw),
		loyalty: numericStat(loyaltyRaw),
		powerRaw,
		toughnessRaw,
		keywordsNorm: oracle.keywords.map(normalize),
		legalities: oracle.legalities,
		layout: oracle.layout,
		reserved: oracle.reserved,
		isExtra: isExtraCard(oracle, prints),
		edhrecRank: oracle.edhrecRank,
		producedMana: producedManaOf(oracle),
		localized,
		localizedGrams: gramsOfLocalized(localized),
		flavorNamesNorm: [
			...new Set(sorted.flatMap((p) => (p.flavorName ? [normalize(p.flavorName)] : [])))
		],
		printings: indexed,
		printingSets: ` ${[...new Set(indexed.map((p) => p.set))].join(' ')} `,
		printingLangs: ` ${[...new Set(indexed.map((p) => p.lang))].join(' ')} `,
		preferred: preferredAt >= 0 ? preferredAt : 0
	};
}

/** Costruisce l'indice in memoria (puro: nessun accesso al database). Mantiene l'ordine di `oracles`. */
export function buildIndex(
	oracles: OracleInput[],
	printingRows: PrintingInput[],
	prices: PriceMap
): SearchIndex {
	const byOracle = new Map<string, PrintingInput[]>();
	for (const p of printingRows) {
		const list = byOracle.get(p.oracleId);
		if (list) list.push(p);
		else byOracle.set(p.oracleId, [p]);
	}

	const cards = oracles.map((oracle) =>
		buildCard(oracle, byOracle.get(oracle.oracleId) ?? [], prices)
	);
	const byOracleId = new Map(cards.map((card) => [card.oracleId, card]));
	const byPrinting = new Map<string, IndexedCard>();
	for (const card of cards) {
		for (const p of card.printings) byPrinting.set(printingKey(p.set, p.cn, p.lang), card);
	}
	const names = cards.flatMap((card) => [card.name, ...card.localized.map((l) => l.name)]);

	return { cards, byOracleId, byPrinting, trigrams: buildTrigrams(names), builtAt: new Date() };
}

/** Colonne tipizzate di `oracle_cards` senza il JSON grezzo `data` e senza `defense`. */
function oracleColumns() {
	const { data: _data, defense: _defense, ...rest } = getTableColumns(oracleCards);
	void _data;
	void _defense;
	return rest;
}

/** Solo le colonne di `printings` in PRINTING_COLUMNS. */
function printingColumns() {
	const all = getTableColumns(printings);
	return Object.fromEntries(PRINTING_COLUMNS.map((key) => [key, all[key]])) as Pick<
		typeof all,
		(typeof PRINTING_COLUMNS)[number]
	>;
}

/**
 * Legge Postgres (solo le colonne che l'indice usa: mai `data`, delle immagini solo `normal`) e i
 * prezzi dell'ultimo snapshot, e costruisce l'indice. Durante la ricarica notturna l'indice vecchio
 * resta in memoria: meno righe lette, picco di heap più basso.
 */
export async function loadIndex(db: Db, opts: { oracleIds?: string[] } = {}): Promise<SearchIndex> {
	// fase 10 §9: an index of a few cards only (the new ones of the saved searches)
	const only = opts.oracleIds;
	if (only && only.length === 0) return buildIndex([], [], new Map());
	const [oracles, printingRows, priceRows, cmRows, ctRows, trendRows] = await Promise.all([
		db
			.select({
				...oracleColumns(),
				// solo `produced_mana` del JSON grezzo, non tutto `data`
				producedMana: sql<string[] | null>`(
					SELECT array_agg(x) FROM jsonb_array_elements_text(${oracleCards.data}->'produced_mana') AS x
				)`
			})
			.from(oracleCards)
			.where(only ? inArray(oracleCards.oracleId, only) : undefined)
			.orderBy(oracleCards.name),
		db
			.select({
				...printingColumns(),
				// [{normal}, {normal}] invece di tutte le dimensioni (small, large, art_crop) di ogni faccia
				imageUris: sql<Pick<FaceImageUris, 'normal'>[] | null>`(
					SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('normal', face->'normal')) ORDER BY n)
					FROM jsonb_array_elements(${printings.imageUris}) WITH ORDINALITY AS faces(face, n)
				)`,
				setType: sets.setType
			})
			.from(printings)
			.leftJoin(sets, eq(sets.code, printings.setCode))
			.where(only ? inArray(printings.oracleId, only) : undefined),
		loadPriceRows(db, only)
	]).then(([o, p, rows]) => [o, p, ...rows] as const);

	const prices: PriceMap = new Map(
		priceRows.map((row) => [row.printingId, { eur: row.eur, usd: row.usd }])
	);
	const entry = (id: string) => {
		let price = prices.get(id);
		if (!price) prices.set(id, (price = { eur: null, usd: null }));
		return price;
	};
	const euro = (cents: number | null) => (cents === null ? null : cents / 100);
	// The plain low, else the foil one; an out-of-scale low counts as its reference (the trend).
	// printings whose `cm` is the foil low: their `priceTrend` is the foil one
	const foilCm = new Set<string>();
	for (const row of cmRows) {
		const ref = lowReferences(row);
		const low = credibleLow(row.low, ref.plain);
		const lowFoil = credibleLow(row.lowFoil, ref.foil);
		if (low === null && lowFoil !== null) foilCm.add(row.printingId);
		// a zero trend is Cardmarket's "no sales"
		const trendFoil = row.trendFoil || null;
		Object.assign(entry(row.printingId), {
			cm: euro(low ?? lowFoil),
			cmFoil: euro(lowFoil),
			trendPrice: euro(row.trend || trendFoil),
			trendPriceFoil: euro(trendFoil),
			trendPriceNonfoil: euro(row.trend || null),
			cmProduct: row.product
		});
	}
	for (const row of ctRows)
		Object.assign(entry(row.printingId), {
			ct: row.ct,
			ctFoil: row.ctFoil,
			ctNonfoil: row.ctNonfoil
		});
	const trends = new Map<string, { normal: PriceTrend | null; foil: PriceTrend | null }>();
	for (const row of trendRows) {
		const t = trends.get(row.printingId) ?? { normal: null, foil: null };
		t[row.foil ? 'foil' : 'normal'] = {
			direction: directionOf(row.change),
			change: row.change,
			days: row.days,
			source: row.source as TrendSource
		};
		trends.set(row.printingId, t);
	}
	for (const [id, t] of trends)
		Object.assign(entry(id), {
			priceTrend: foilCm.has(id) ? t.foil : t.normal,
			priceTrendFoil: t.foil
		});
	return buildIndex(oracles, printingRows, prices);
}

/**
 * The current prices the index reads: the last snapshot, Cardmarket, CardTrader and the trends.
 * With `only` (oracle ids), just the prices of their printings (fase 10 §9: the nightly index of the
 * new cards never reads the whole price tables).
 */
export function loadPriceRows(db: Db, only?: string[]) {
	const ofOracles = only
		? db.select({ id: printings.id }).from(printings).where(inArray(printings.oracleId, only))
		: null;
	const mine = (column: Parameters<typeof inArray>[0]) =>
		ofOracles ? inArray(column, ofOracles) : undefined;
	return Promise.all([
		db
			.select({
				printingId: priceSnapshots.printingId,
				// like Scryfall: the plain price, else the foil one, else the etched one
				eur: sql<number | null>`coalesce(${priceSnapshots.eur}, ${priceSnapshots.eurFoil})::float8`,
				usd: sql<
					number | null
				>`coalesce(${priceSnapshots.usd}, ${priceSnapshots.usdFoil}, ${priceSnapshots.usdEtched})::float8`
			})
			.from(priceSnapshots)
			.where(
				and(
					sql`${priceSnapshots.date} = (SELECT max(date) FROM price_snapshots)`,
					mine(priceSnapshots.printingId)
				)
			),
		// Cardmarket: one product for every language of the printing, but Scryfall puts `cardmarket_id`
		// (almost) only on the English one: the others take it from the same set and number.
		// In cents, for the out-of-scale lows below.
		db.execute<{ printingId: string; product: number } & Omit<CardmarketPrice, 'idProduct'>>(sql`
			WITH ids AS (
				SELECT set_code, collector_number, min(cardmarket_id) AS id
				FROM ${printings} WHERE cardmarket_id IS NOT NULL
				GROUP BY set_code, collector_number
			)
			SELECT p.id AS "printingId", c.id_product AS product, c.low, c.trend, c.avg30,
				c.low_foil AS "lowFoil", c.trend_foil AS "trendFoil", c.avg30_foil AS "avg30Foil"
			FROM ${printings} p
			LEFT JOIN ids ON ids.set_code = p.set_code AND ids.collector_number = p.collector_number
			JOIN ${cardmarketPricesCurrent} c ON c.id_product = coalesce(p.cardmarket_id, ids.id)
			${
				only
					? sql`WHERE p.oracle_id IN (${sql.join(
							only.map((id) => sql`${id}::uuid`),
							sql`, `
						)})`
					: sql``
			}`),
		// CardTrader: already per printing (language); the plain minimum, else the foil one
		db
			.select({
				printingId: cardtraderPricesCurrent.printingId,
				ct: sql<number>`(coalesce(
					min(${cardtraderPricesCurrent.min}) FILTER (WHERE NOT ${cardtraderPricesCurrent.foil}),
					min(${cardtraderPricesCurrent.min}) FILTER (WHERE ${cardtraderPricesCurrent.foil})
				) / 100.0)::float8`,
				ctFoil: sql<
					number | null
				>`(min(${cardtraderPricesCurrent.min}) FILTER (WHERE ${cardtraderPricesCurrent.foil}) / 100.0)::float8`,
				ctNonfoil: sql<
					number | null
				>`(min(${cardtraderPricesCurrent.min}) FILTER (WHERE NOT ${cardtraderPricesCurrent.foil}) / 100.0)::float8`
			})
			.from(cardtraderPricesCurrent)
			.where(mine(cardtraderPricesCurrent.printingId))
			.groupBy(cardtraderPricesCurrent.printingId),
		// the 30-day trends of the price job (fase 10 §4)
		db.select().from(priceTrends).where(mine(priceTrends.printingId))
	]);
}
