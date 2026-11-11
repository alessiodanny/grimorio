import type { Op, Value } from './ast.ts';
import type { Diagnostic } from './diagnostics.ts';
import type { PriceTrend } from '../prices/history.ts';

export interface ImageRef {
	normal: string;
	back?: string;
} // small = normal.replace('/normal/','/small/')

export interface IndexedPrinting {
	id: string;
	set: string;
	cn: string;
	lang: string;
	rarityRank: number; // common0 uncommon1 rare2 mythic3 special4 bonus5
	year: number;
	released: string;
	artistNorm: string | null;
	eur: number | null;
	usd: number | null;
	/** Minimo Cardmarket (price guide), uguale per tutte le lingue della stampa. */
	cm: number | null;
	/** Minimo CardTrader in condizione NM o migliore, nella lingua di questa stampa. */
	ct: number | null;
	/** Gli stessi prezzi della sola versione foil (fase 4: valore della collezione). */
	cmFoil: number | null;
	ctFoil: number | null;
	/** Trend Cardmarket in euro (fase 10 §5: il valore della collezione): il normale, altrimenti il foil; 0 è nessuna vendita. */
	trendPrice: number | null;
	/** Trend Cardmarket della versione foil. */
	trendPriceFoil: number | null;
	/**
	 * Minimo CardTrader e trend Cardmarket della sola versione normale (fase 10 §8): mai il foil al suo
	 * posto, come invece fanno `ct` e `trendPrice`.
	 */
	ctNonfoil: number | null;
	trendPriceNonfoil: number | null;
	/** Prodotto Cardmarket della stampa (quello dei prezzi di oggi), o null senza prezzi Cardmarket. */
	cmProduct: number | null;
	/** Tendenza a 30 giorni della stessa finitura di `cm` (fase 10 §4): foil quando `cm` è il minimo foil. */
	priceTrend: PriceTrend | null;
	/** Tendenza a 30 giorni della versione foil, per `cmFoil`. */
	priceTrendFoil: PriceTrend | null;
	/** Finiture in cui la stampa esiste (`finishes` di Scryfall). */
	finishes: readonly ('nonfoil' | 'foil' | 'etched')[];
	image: ImageRef | null;
	promo: boolean;
	digital: boolean;
	highres: boolean;
	/** Stampa che Scryfall ignora senza include:extras (set memorabilia o token, playtest). */
	hidden: boolean;
}

export interface Localized {
	lang: string;
	name: string;
	nameNorm: string;
	typeNorm: string;
	textNorm: string;
	typeLine: string | null;
	text: string | null;
}

export interface CardFace {
	name: string;
	nameNorm: string;
	manaCost: string;
	typeLine: string;
	typeNorm: string;
	text: string;
	textNorm: string;
	/** Colori della faccia; per le carte senza colori per faccia (split, avventure) quelli della carta. */
	colorMask: number;
	manaSymbols: Record<string, number>;
	power: number | null;
	toughness: number | null;
	loyalty: number | null;
}

/**
 * Come Scryfall, `c`, `m`, `pow`, `tou`, `loy` e `is:vanilla` corrispondono se basta una faccia;
 * i campi omonimi della carta servono all'ordinamento e alla visualizzazione.
 */
export interface IndexedCard {
	oracleId: string;
	name: string;
	nameNorm: string;
	faces: CardFace[]; // sempre ≥1 faccia
	typeNorm: string;
	textNorm: string; // tutte le facce unite da '\n'
	manaCost: string;
	manaSymbols: Record<string, number>; // {R:2, '1':1, 'G/U':1}
	cmc: number;
	colorMask: number;
	identityMask: number;
	power: number | null;
	toughness: number | null;
	loyalty: number | null; // '*' → 0, assente → null
	powerRaw: string | null;
	toughnessRaw: string | null;
	keywordsNorm: string[];
	legalities: Record<string, string>;
	layout: string;
	reserved: boolean;
	isExtra: boolean;
	edhrecRank: number | null;
	/** Colori di mana che la carta produce (W U B R G C), per le statistiche dei deck. */
	producedMana: string[];
	localized: Localized[];
	/** Trigrammi di nomi, tipi e testi localizzati (vedi grams.ts); assente senza voci localizzate. */
	localizedGrams?: Uint32Array;
	/** Nomi alternativi (`flavor_name`) delle stampe, normalizzati: la ricerca per nome li include. */
	flavorNamesNorm: string[];
	printings: IndexedPrinting[];
	/** Set e lingue distinti delle stampe, come " lea m19 " e " en ja ": s: e lang: senza stampa. */
	printingSets?: string;
	printingLangs?: string;
	preferred: number; // indice in printings
}

/**
 * Gli operatori a livello di stampa (`s`, `r`, `a`, `year`, `lang`, `eur`, `usd`):
 * se ricevono `p` valutano quella stampa, altrimenti true se almeno una stampa corrisponde.
 * Gli operatori a livello di carta ignorano `p`.
 */
export type Predicate = (card: IndexedCard, p?: IndexedPrinting) => boolean;
export type CompileOutput = Predicate | { warning: Diagnostic };
export interface OperatorDef {
	keys: string[];
	/** Operatore a livello di stampa: la ricerca valuta la query stampa per stampa. */
	printing?: boolean;
	/**
	 * Come Scryfall, un termine con questo operatore (anche negato) mostra le carte nascoste di
	 * default, come `include:extras` (s:, a:, banned:, lang: non inglese).
	 */
	revealsExtras?: (raw: string) => boolean;
	/** Costo relativo di valutazione (1 = un campo della carta): in un and si valuta prima il più economico. */
	cost?: number;
	compile(op: Op, value: Value): CompileOutput;
}
