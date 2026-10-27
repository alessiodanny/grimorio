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
