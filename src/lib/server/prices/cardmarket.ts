/**
 * Cardmarket price guide (spec fase 2 §3.1): a public file, updated daily, one entry per product.
 * A product covers every language of a printing and shares its id with Scryfall's `cardmarket_id`.
 * Prices are in EUR; we keep low, trend and 30-day average, plain and foil, in integer cents.
 */

export const PRICE_GUIDE_URL =
	'https://downloads.s3.cardmarket.com/productCatalog/priceGuide/price_guide_1.json';

export interface CardmarketPrice {
	idProduct: number;
	low: number | null;
	trend: number | null;
	avg30: number | null;
	lowFoil: number | null;
	trendFoil: number | null;
	avg30Foil: number | null;
}

export interface PriceGuide {
	createdAt: string;
	prices: CardmarketPrice[];
	/** Entries whose `idProduct` appeared earlier in the file (the last one wins). */
	duplicates: number;
}

const MAX_RETRIES = 3;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Euro → cents, rounding half up. `toPrecision` absorbs float noise (0.075 * 100 = 7.4999…). */
export function toCents(euro: number | null | undefined): number | null {
	if (euro == null) return null;
	return Math.round(Number((euro * 100).toPrecision(12)));
}

/**
 * Il minimo è il singolo annuncio più economico, in qualunque lingua e condizione: a volte è fuori
 * scala, in alto (Ajani Goldmane SLD 745, il 2026-10-28: 5.000 € con un trend foil di 212 €) o in
 * basso (Counterspell 5ED, il 2026-10-29: 0,03 € con un trend di 1,43 €). Oltre `LOW_MAX_RATIO` volte
 * il riferimento, o sotto la sua `LOW_MAX_RATIO`-esima parte, non è più un prezzo (spec fase 2,
 * «Minimi fuori scala»).
 */
export const LOW_MAX_RATIO = 5;

/**
 * Il riferimento con cui si giudica il minimo: il trend (0 = nessuna vendita), altrimenti la media
 * a 30 giorni; senza vendite di quella finitura, quelli dell'altra. Nei prodotti solo foil il
 * minimo normale è quello foil; nelle stampe solo normali ci sono annunci foil da 1.000 € per carte
 * da pochi centesimi. `null` se il prodotto non ha vendite.
 */
export function lowReferences(p: Omit<CardmarketPrice, 'idProduct'>): {
	plain: number | null;
	foil: number | null;
} {
	const first = (...prices: (number | null)[]) => prices.find((x) => x !== null && x > 0) ?? null;
	const plain = first(p.trend, p.avg30);
	const foil = first(p.trendFoil, p.avg30Foil);
	return { plain: plain ?? foil, foil: foil ?? plain };
}

export const isOutlierLow = (low: number | null, reference: number | null) =>
	low !== null &&
	reference !== null &&
	(low > LOW_MAX_RATIO * reference || low * LOW_MAX_RATIO < reference);

/** Il minimo, o il riferimento quando il minimo è fuori scala. */
export const credibleLow = (low: number | null, reference: number | null) =>
	isOutlierLow(low, reference) ? reference : low;

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null;

function priceOf(entry: Record<string, unknown>, key: string): number | null {
	const value = entry[key];
	return typeof value === 'number' && Number.isFinite(value) ? toCents(value) : null;
}

/** Validates and converts the parsed JSON of `price_guide_1.json`; entries without any price are dropped. */
export function parsePriceGuide(json: unknown): PriceGuide {
	if (!isRecord(json)) throw new Error('Cardmarket price guide: expected a JSON object');
	if (!Array.isArray(json.priceGuides)) {
		throw new Error('Cardmarket price guide: missing "priceGuides" array');
	}
	const byId = new Map<number, CardmarketPrice>();
	let duplicates = 0;
	for (const entry of json.priceGuides) {
		if (!isRecord(entry) || !Number.isInteger(entry.idProduct)) {
			throw new Error(
				`Cardmarket price guide: invalid idProduct in ${JSON.stringify(entry).slice(0, 100)}`
			);
		}
		const price: CardmarketPrice = {
			idProduct: entry.idProduct as number,
			low: priceOf(entry, 'low'),
			trend: priceOf(entry, 'trend'),
			avg30: priceOf(entry, 'avg30'),
			lowFoil: priceOf(entry, 'low-foil'),
			trendFoil: priceOf(entry, 'trend-foil'),
			avg30Foil: priceOf(entry, 'avg30-foil')
		};
		if (byId.has(price.idProduct)) duplicates++;
		byId.set(price.idProduct, price);
	}
	const prices = [...byId.values()].filter(
		(p) =>
			p.low !== null ||
			p.trend !== null ||
			p.avg30 !== null ||
			p.lowFoil !== null ||
			p.trendFoil !== null ||
			p.avg30Foil !== null
	);
	return { createdAt: String(json.createdAt ?? ''), prices, duplicates };
}

/** Downloads and parses the price guide; server errors are retried with exponential backoff. */
export async function fetchPriceGuide(
	opts: { fetchImpl?: typeof fetch; retryBaseMs?: number } = {}
): Promise<PriceGuide> {
	const fetchImpl = opts.fetchImpl ?? fetch;
	const retryBaseMs = opts.retryBaseMs ?? 1000;
	for (let attempt = 0; ; attempt++) {
		const res = await fetchImpl(PRICE_GUIDE_URL);
		if (res.ok) return parsePriceGuide(await res.json());
		void res.body?.cancel();
		if (res.status < 500 || attempt >= MAX_RETRIES) {
			throw new Error(`Cardmarket price guide download failed: ${res.status} ${res.statusText}`);
		}
		await sleep(retryBaseMs * 2 ** attempt);
	}
}
