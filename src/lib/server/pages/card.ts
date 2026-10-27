import { asc, eq } from 'drizzle-orm';
import { B, G, R, U, W } from '../../query/colors.ts';
import type { IndexedCard, IndexedPrinting, Localized } from '../../query/types.ts';
import type { Db } from '../db/client.ts';
import { rulings } from '../db/schema.ts';
import type { SearchIndex } from '../index/build.ts';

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
