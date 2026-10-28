/**
 * CardTrader API v2 client (spec fase 2 §3.2). Requests are serialised and spaced (the API allows
 * 200 requests per 10 s overall and 10 per second on the marketplace): 8 per second by default.
 * The token is sent as a bearer header and never ends up in error messages.
 */

import { parseShippingMethods } from '../../buy/shipping.ts';
import type { ShippingMethod } from '../../buy/types.ts';

const API = 'https://api.cardtrader.com/api/v2';
const MAX_RETRIES = 3;

export interface CtBlueprint {
	id: number;
	expansionId: number;
	name: string;
	version: string | null;
	scryfallId: string | null;
	cardMarketIds: number[];
}

/** The seller of an offer (spec fase 5 §3): public on CardTrader. */
export interface CtSeller {
	id: number;
	username: string;
	/** ISO 3166-1 alpha-2, upper case; '' when missing. */
	country: string;
	/** `user_type` is `pro`. */
	pro: boolean;
}

export interface CtProduct {
	blueprintId: number;
	priceCents: number;
	currency: string;
	quantity: number;
	graded: boolean;
	onVacation: boolean;
	condition: string | null;
	/** CardTrader language code (`mtg_language`), see `toScryfallLang` in `cardtrader.ts`. */
	language: string | null;
	foil: boolean;
	signed: boolean;
	altered: boolean;
	/** Can be bought through CardTrader Zero (`user.can_sell_via_hub`). */
	zero: boolean;
	/** Null when the answer has no usable seller id or username. */
	seller: CtSeller | null;
}

export interface CardTraderClient {
	/** Checks the token. */
	info(): Promise<{ id: number; name: string }>;
	magicGameId(): Promise<number>;
	expansions(gameId: number): Promise<{ id: number; code: string; name: string }[]>;
	blueprints(expansionId: number): Promise<CtBlueprint[]>;
	/** The products of every blueprint of the expansion, cheapest first, by blueprint id. */
	products(
		expansionId: number,
		opts: { language: string; foil: boolean }
	): Promise<Map<number, CtProduct[]>>;
	/** A seller's shipping methods towards the country of the token's account (spec fase 5 §3). */
	shippingMethods(username: string): Promise<ShippingMethod[]>;
}

export interface CardTraderClientOptions {
	token: string;
	fetchImpl?: typeof fetch;
	/** Minimum delay between the start of two requests. Default 125 ms (8 per second). */
	minIntervalMs?: number;
	/** First retry delay; doubles on every further retry. Default 1000 ms. */
	retryBaseMs?: number;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const isRetryable = (status: number) => status === 429 || status >= 500;

type Json = Record<string, unknown>;
const isRecord = (value: unknown): value is Json => typeof value === 'object' && value !== null;
const str = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const int = (value: unknown): number => (Number.isInteger(value) ? (value as number) : NaN);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;
/**
 * The Scryfall id of a blueprint, lowercase, or null. Some variants carry a suffix
 * (`…-b714-e`, seen on 2026-10-27): the leading UUID is the printing.
 */
function scryfallIdOf(value: unknown): string | null {
	const match = typeof value === 'string' ? UUID.exec(value.toLowerCase()) : null;
	return match ? match[0] : null;
}

/** Lists come either bare or wrapped as `{ array: [...] }` (the documented `/games` example). */
function listOf(json: unknown, what: string): Json[] {
	const list = Array.isArray(json) ? json : isRecord(json) ? json.array : undefined;
	if (!Array.isArray(list)) throw new Error(`CardTrader ${what}: expected a list`);
	return list.filter(isRecord);
}

function toBlueprint(b: Json): CtBlueprint {
	return {
		id: int(b.id),
		expansionId: int(b.expansion_id),
		name: str(b.name) ?? '',
		version: str(b.version) || null, // "" when the blueprint has no variant
		scryfallId: scryfallIdOf(b.scryfall_id),
		cardMarketIds: Array.isArray(b.card_market_ids)
			? b.card_market_ids.filter((id): id is number => Number.isInteger(id))
			: []
	};
}

function toProduct(p: Json, blueprintId: number): CtProduct {
	const price = isRecord(p.price) ? p.price : {};
	const props = isRecord(p.properties_hash) ? p.properties_hash : {};
	const user = isRecord(p.user) ? p.user : {};
	return {
		blueprintId,
		priceCents: int(price.cents),
		currency: str(price.currency) ?? '',
		quantity: Number.isInteger(p.quantity) ? (p.quantity as number) : 0,
		graded: p.graded === true,
		onVacation: p.on_vacation === true,
		condition: str(props.condition),
		language: str(props.mtg_language),
		foil: props.mtg_foil === true,
		signed: props.signed === true,
		altered: props.altered === true,
		zero: user.can_sell_via_hub === true,
		seller: sellerOf(user)
	};
}

function sellerOf(user: Json): CtSeller | null {
	const id = int(user.id);
	const username = str(user.username);
	if (!Number.isInteger(id) || !username) return null;
	return {
		id,
		username,
		country: (str(user.country_code) ?? '').toUpperCase(),
		pro: user.user_type === 'pro'
	};
}

export function createCardTraderClient(opts: CardTraderClientOptions): CardTraderClient {
	const fetchImpl = opts.fetchImpl ?? fetch;
	const minIntervalMs = opts.minIntervalMs ?? 125;
	const retryBaseMs = opts.retryBaseMs ?? 1000;
	const headers = { Authorization: `Bearer ${opts.token}`, Accept: 'application/json' };

	// Requests (including retries) are serialised through this chain of start times.
	let gate: Promise<void> = Promise.resolve();
	let lastStart = -Infinity;
	function throttle(): Promise<void> {
		const turn = gate.then(async () => {
			const wait = lastStart + minIntervalMs - performance.now();
			if (wait > 0) await sleep(wait);
			lastStart = performance.now();
		});
		gate = turn.catch(() => undefined);
		return turn;
	}

	async function getJson(path: string): Promise<unknown> {
		for (let attempt = 0; ; attempt++) {
			await throttle();
			const res = await fetchImpl(`${API}${path}`, { headers });
			if (res.ok) return res.json();
			void res.body?.cancel();
			if (!isRetryable(res.status) || attempt >= MAX_RETRIES) {
				throw new Error(`CardTrader request failed: ${res.status} ${res.statusText} (${path})`);
			}
			await sleep(retryBaseMs * 2 ** attempt);
		}
	}

	return {
		async info() {
			const json = await getJson('/info');
			if (!isRecord(json)) throw new Error('CardTrader /info: expected an object');
			return { id: int(json.id), name: str(json.name) ?? '' };
		},
		async magicGameId() {
			const games = listOf(await getJson('/games'), '/games');
			const magic = games.find((g) => g.name === 'Magic');
			if (!magic) throw new Error('CardTrader /games: Magic not found');
			return int(magic.id);
		},
		async expansions(gameId) {
			return listOf(await getJson('/expansions'), '/expansions')
				.filter((e) => e.game_id === gameId)
				.map((e) => ({ id: int(e.id), code: str(e.code) ?? '', name: str(e.name) ?? '' }));
		},
		async blueprints(expansionId) {
			const json = await getJson(`/blueprints/export?expansion_id=${expansionId}`);
			return listOf(json, '/blueprints/export').map(toBlueprint);
		},
		async products(expansionId, { language, foil }) {
			const query = new URLSearchParams({
				expansion_id: String(expansionId),
				language,
				foil: String(foil)
			});
			const json = await getJson(`/marketplace/products?${query}`);
			if (!isRecord(json)) throw new Error('CardTrader /marketplace/products: expected an object');
			const byBlueprint = new Map<number, CtProduct[]>();
			for (const [key, list] of Object.entries(json)) {
				const blueprintId = Number(key);
				if (!Number.isInteger(blueprintId) || !Array.isArray(list)) continue;
				byBlueprint.set(
					blueprintId,
					list.filter(isRecord).map((p) => toProduct(p, blueprintId))
				);
			}
			return byBlueprint;
		},
		async shippingMethods(username) {
			const query = new URLSearchParams({ username });
			return parseShippingMethods(await getJson(`/shipping_methods?${query}`));
		}
	};
}
