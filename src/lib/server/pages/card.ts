import { asc, eq, sql } from 'drizzle-orm';
import { B, G, R, U, W } from '../../query/colors.ts';
import type { IndexedCard, IndexedPrinting, Localized } from '../../query/types.ts';
import type { Db } from '../db/client.ts';
import {
	cardmarketPricesCurrent,
	cardtraderPricesCurrent,
	printings as printingsTable,
	rulings
} from '../db/schema.ts';
import { printingKey, type SearchIndex } from '../index/build.ts';
import { isOutlierLow, lowReferences } from '../prices/cardmarket.ts';

export interface CardDetail {
	oracleId: string;
	name: string;
	layout: string;
	manaCost: string;
	cmc: number;
	typeLine: string;
	colors: string[];
	colorIdentity: string[];
	power: string | null;
	toughness: string | null;
	reserved: boolean;
	edhrecRank: number | null;
	faces: { name: string; manaCost: string; typeLine: string; text: string; colors: string[] }[];
	legalities: Record<string, string>;
	localized: Pick<Localized, 'lang' | 'name' | 'typeLine' | 'text'>[];
	/** Tutte le stampe, con il prezzo corrente (ultimo snapshot) già nell'indice. */
	printings: Pick<
		IndexedPrinting,
		| 'id'
		| 'set'
		| 'cn'
		| 'lang'
		| 'rarityRank'
		| 'released'
		| 'image'
		| 'eur'
		| 'usd'
		| 'cm'
		| 'ct'
		| 'promo'
		| 'digital'
	>[];
	rulings: { publishedAt: string; comment: string }[];
}

const LETTERS: [string, number][] = [
	['W', W],
	['U', U],
	['B', B],
	['R', R],
	['G', G]
];
const lettersOf = (mask: number): string[] =>
	LETTERS.filter(([, bit]) => mask & bit).map(([letter]) => letter);

function toDetail(card: IndexedCard): Omit<CardDetail, 'rulings'> {
	return {
		oracleId: card.oracleId,
		name: card.name,
		layout: card.layout,
		manaCost: card.manaCost,
		cmc: card.cmc,
		typeLine: card.faces.map((f) => f.typeLine).join(' // '),
		colors: lettersOf(card.colorMask),
		colorIdentity: lettersOf(card.identityMask),
		power: card.powerRaw,
		toughness: card.toughnessRaw,
		reserved: card.reserved,
		edhrecRank: card.edhrecRank,
		faces: card.faces.map((f) => ({
			name: f.name,
			manaCost: f.manaCost,
			typeLine: f.typeLine,
			text: f.text,
			colors: lettersOf(f.colorMask)
		})),
		legalities: card.legalities,
		localized: card.localized.map(({ lang, name, typeLine, text }) => ({
			lang,
			name,
			typeLine,
			text
		})),
		printings: card.printings.map((p) => ({
			id: p.id,
			set: p.set,
			cn: p.cn,
			lang: p.lang,
			rarityRank: p.rarityRank,
			released: p.released,
			image: p.image,
			eur: p.eur,
			usd: p.usd,
			cm: p.cm,
			ct: p.ct,
			promo: p.promo,
			digital: p.digital
		}))
	};
}

/** Dati completi di una carta: dall'indice tutto tranne i ruling, che si leggono da Postgres. `null` se la carta non esiste. */
export async function getCardDetail(
	db: Db,
	index: SearchIndex,
	oracleId: string
): Promise<CardDetail | null> {
	const card = index.byOracleId.get(oracleId);
	if (!card) return null; // evita anche una query con un uuid malformato
	const rows = await db
		.select({ publishedAt: rulings.publishedAt, comment: rulings.comment })
		.from(rulings)
		.where(eq(rulings.oracleId, oracleId))
		.orderBy(asc(rulings.publishedAt), asc(rulings.id));
	return { ...toDetail(card), rulings: rows };
}

/** Stampa mostrata dalla pagina carta: i dati dell'indice più quelli che si leggono solo da Postgres. */
export type PageDetailPrinting = IndexedPrinting & {
	artist: string | null;
	/** Nome della rarità come lo dà Scryfall (`common`, `rare`, `mythic`...). */
	rarity: string;
	/** Link alla stampa su Scryfall (da `data`, letto solo qui). */
	scryfallUri: string | null;
	/**
	 * Prodotto Cardmarket (uguale per tutte le lingue della stampa): Scryfall lo mette quasi solo
	 * sulla stampa inglese, quindi le altre lingue lo prendono dallo stesso set e numero.
	 */
	cardmarketId: number | null;
	/** Nome, tipo e testo stampati; le facce sono unite da ` // ` (testo: `\n//\n`). */
	printedName: string | null;
	printedTypeLine: string | null;
	printedText: string | null;
};
export type CardPageDetail = CardDetail & { printing: PageDetailPrinting };

/**
 * Pagina carta: la stampa `set` + `cn` + `lang` (set e lingua senza distinzione tra maiuscole, il
 * numero esatto) con i dati della carta, tutte le stampe e i ruling. `null` se la combinazione non esiste.
 */
export async function getCardByPrinting(
	db: Db,
	index: SearchIndex,
	set: string,
	cn: string,
	lang: string
): Promise<CardPageDetail | null> {
	const setCode = set.toLowerCase();
	const language = lang.toLowerCase();
	// la carta dalla mappa dell'indice, poi la stampa tra le sue (al più qualche migliaio)
	const card = index.byPrinting.get(printingKey(setCode, cn, language));
	const printing = card?.printings.find(
		(p) => p.set === setCode && p.cn === cn && p.lang === language
	);
	if (!card || !printing) return null;
	const [detail, [row]] = await Promise.all([
		getCardDetail(db, index, card.oracleId),
		db
			.select({
				artist: printingsTable.artist,
				rarity: printingsTable.rarity,
				printedName: printingsTable.printedName,
				printedTypeLine: printingsTable.printedTypeLine,
				printedText: printingsTable.printedText,
				scryfallUri: sql<string | null>`${printingsTable.data}->>'scryfall_uri'`,
				// Scryfall puts it (almost) only on the English printing: the same set and number has it
				cardmarketId: sql<number | null>`coalesce(printings.cardmarket_id, (
					SELECT min(e.cardmarket_id) FROM printings e
					WHERE e.set_code = printings.set_code
						AND e.collector_number = printings.collector_number
				))`
			})
			.from(printingsTable)
			.where(eq(printingsTable.id, printing.id))
	]);
	if (!detail || !row) return null;
	return { ...detail, printing: { ...printing, ...row } };
}

/** Prezzi di una stampa in euro (spec fase 2 §7.1); `null` se la fonte non ne ha. */
export interface PrintingPrices {
	cardmarket: {
		low: number | null;
		trend: number | null;
		avg30: number | null;
		lowFoil: number | null;
		trendFoil: number | null;
		avg30Foil: number | null;
		date: string;
	} | null;
	cardtrader: {
		/** Nella lingua della stampa: minimo NM e minimo con CardTrader Zero, normale e foil. */
		lang: {
			min: number | null;
			minZero: number | null;
			minFoil: number | null;
			minZeroFoil: number | null;
		};
		/** Stesso set e numero, qualsiasi lingua. */
		anyLang: { min: number | null; minFoil: number | null };
		blueprintId: number;
		date: string;
	} | null;
}

const euro = (cents: number | null) => (cents === null ? null : cents / 100);

/** Prezzi Cardmarket e CardTrader correnti della stampa mostrata dalla pagina carta. */
export async function getPrintingPrices(
	db: Db,
	printing: Pick<PageDetailPrinting, 'id' | 'set' | 'cn' | 'cardmarketId'>
): Promise<PrintingPrices> {
	const cm = cardmarketPricesCurrent;
	const ct = cardtraderPricesCurrent;
	const [cmRows, ctRows] = await Promise.all([
		printing.cardmarketId === null
			? []
			: db.select().from(cm).where(eq(cm.idProduct, printing.cardmarketId)),
		// tutte le lingue della stessa stampa (set + numero), per il minimo in qualsiasi lingua
		db
			.select({
				printingId: ct.printingId,
				foil: ct.foil,
				min: ct.min,
				minZero: ct.minZero,
				blueprintId: ct.blueprintId,
				date: ct.date
			})
			.from(ct)
			.innerJoin(printingsTable, eq(printingsTable.id, ct.printingId))
			.where(
				sql`${printingsTable.setCode} = ${printing.set} AND ${printingsTable.collectorNumber} = ${printing.cn}`
			)
	]);

	const [c] = cmRows;
	// un minimo fuori scala non si mostra: trend e media accanto dicono quanto vale la carta
	const ref = c ? lowReferences(c) : { plain: null, foil: null };
	const cardmarket = c
		? {
				low: isOutlierLow(c.low, ref.plain) ? null : euro(c.low),
				trend: euro(c.trend),
				avg30: euro(c.avg30),
				lowFoil: isOutlierLow(c.lowFoil, ref.foil) ? null : euro(c.lowFoil),
				trendFoil: euro(c.trendFoil),
				avg30Foil: euro(c.avg30Foil),
				date: c.date
			}
		: null;

	if (ctRows.length === 0) return { cardmarket, cardtrader: null };
	const own = (foil: boolean) =>
		ctRows.find((r) => r.printingId === printing.id && r.foil === foil);
	const cheapest = (foil: boolean) => {
		const mins = ctRows.filter((r) => r.foil === foil && r.min !== null).map((r) => r.min!);
		return mins.length ? euro(Math.min(...mins)) : null;
	};
	return {
		cardmarket,
		cardtrader: {
			lang: {
				min: euro(own(false)?.min ?? null),
				minZero: euro(own(false)?.minZero ?? null),
				minFoil: euro(own(true)?.min ?? null),
				minZeroFoil: euro(own(true)?.minZero ?? null)
			},
			anyLang: { min: cheapest(false), minFoil: cheapest(true) },
			blueprintId: ctRows[0].blueprintId,
			date: ctRows[0].date
		}
	};
}
