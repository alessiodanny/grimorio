/**
 * Price sources serving made-up but consistent prices for `tests/fixtures/mini`, with no network.
 * Used by the price job tests, `pnpm seed:fixtures` and the e2e setup.
 *
 * - Cardmarket: every printing with a `cardmarket_id`, low = 10 + (id % 90) cents.
 * - CardTrader: one expansion per set, one blueprint per set + collector number (anchored on its
 *   first printing). For each language the set + number is printed in, a Near Mint offer at
 *   100 + blueprint id cents (through CardTrader Zero when the id is even) and a cheaper Played one.
 *   `ONLY_PLAYED` has only damaged copies: no minimum.
 * - `overrides` replaces the Cardmarket prices of some products (out-of-scale lows, foil prices).
 */
import { readFileSync } from 'node:fs';
import type { CardmarketPrice, PriceGuide } from '../../src/lib/server/prices/cardmarket.ts';
import type {
	CardTraderClient,
	CtBlueprint,
	CtProduct
} from '../../src/lib/server/prices/cardtrader-client.ts';
import { toCardTraderLang, toScryfallLang } from '../../src/lib/server/prices/cardtrader.ts';

interface MiniPrinting {
	id: string;
	set: string;
	collector_number: string;
	lang: string;
	name: string;
	finishes: string[];
	cardmarket_id?: number;
}

const printings: MiniPrinting[] = JSON.parse(
	readFileSync(new URL('./mini/all_cards.json', import.meta.url), 'utf8')
);

/** Set + collector number whose offers are all Played. */
export const ONLY_PLAYED = { set: 'clb', cn: '781' };

export const fakeCardmarketLow = (idProduct: number) => 10 + (idProduct % 90);
export const fakeCardTraderMin = (blueprintId: number) => 100 + blueprintId;

export function createFakeCardmarket(
	overrides: Record<number, Partial<Omit<CardmarketPrice, 'idProduct'>>> = {}
): () => Promise<PriceGuide> {
	return async () => {
		const ids = [...new Set(printings.flatMap((p) => p.cardmarket_id ?? []))];
		return {
			createdAt: '2026-10-27T02:45:28+0100',
			duplicates: 0,
			prices: ids.map((idProduct) => ({
				idProduct,
				low: fakeCardmarketLow(idProduct),
				trend: fakeCardmarketLow(idProduct) + 5,
				avg30: fakeCardmarketLow(idProduct) + 3,
				lowFoil: null,
				trendFoil: null,
				avg30Foil: null,
				...overrides[idProduct]
			}))
		};
	};
}

interface FakeBlueprint extends CtBlueprint {
	set: string;
	cn: string;
	langs: Set<string>;
	foil: boolean;
}

function fakeCatalog() {
	const sets = [...new Set(printings.map((p) => p.set))].sort();
	const expansions = sets.map((code, i) => ({ id: i + 1, code, name: code.toUpperCase() }));
	const blueprints = new Map<number, FakeBlueprint>();
	const bySetCn = new Map<string, FakeBlueprint>();
	for (const p of printings) {
		const key = `${p.set}|${p.collector_number}`;
		let b = bySetCn.get(key);
		if (!b) {
			b = {
				id: bySetCn.size + 1,
				expansionId: expansions.find((e) => e.code === p.set)!.id,
				name: p.name,
				version: null,
				scryfallId: p.id,
				cardMarketIds: p.cardmarket_id ? [p.cardmarket_id] : [],
				set: p.set,
				cn: p.collector_number,
				langs: new Set(),
				foil: false
			};
			bySetCn.set(key, b);
			blueprints.set(b.id, b);
		}
		b.langs.add(p.lang);
		if (p.finishes.includes('foil')) b.foil = true;
	}
	return { expansions, blueprints: [...blueprints.values()] };
}

export interface FakeCardTraderOptions {
	/** Currency of every price (default EUR). */
	currency?: string;
	/** Throws from `products` after this many calls. */
	failAfterProductCalls?: number;
}

export function createFakeCardTrader(opts: FakeCardTraderOptions = {}): CardTraderClient {
	const { expansions, blueprints } = fakeCatalog();
	let productCalls = 0;
	const offer = (b: FakeBlueprint, language: string, foil: boolean): CtProduct[] => {
		const base = {
			blueprintId: b.id,
			currency: opts.currency ?? 'EUR',
			quantity: 1,
			graded: false,
			onVacation: false,
			language,
			foil,
			signed: false,
			altered: false
		};
		const played = { ...base, priceCents: 20, condition: 'Played', zero: false };
		if (b.set === ONLY_PLAYED.set && b.cn === ONLY_PLAYED.cn) return [played];
		const nearMint = {
			...base,
			priceCents: fakeCardTraderMin(b.id) + (foil ? 200 : 0),
			condition: 'Near Mint',
			zero: b.id % 2 === 0
		};
		return [played, nearMint];
	};
	return {
		async info() {
			return { id: 1, name: 'fake' };
		},
		async magicGameId() {
			return 1;
		},
		async expansions() {
			return expansions;
		},
		async blueprints(expansionId) {
			return blueprints
				.filter((b) => b.expansionId === expansionId)
				.map(({ id, expansionId, name, version, scryfallId, cardMarketIds }) => ({
					id,
					expansionId,
					name,
					version,
					scryfallId,
					cardMarketIds
				}));
		},
		async products(expansionId, { language, foil }) {
			if (opts.failAfterProductCalls !== undefined && ++productCalls > opts.failAfterProductCalls) {
				throw new Error('CardTrader request failed: 503 Service Unavailable (fake)');
			}
			const lang = toScryfallLang(language);
			const result = new Map<number, CtProduct[]>();
			for (const b of blueprints) {
				if (b.expansionId !== expansionId || !lang || !b.langs.has(lang)) continue;
				if (foil && !b.foil) continue;
				result.set(b.id, offer(b, toCardTraderLang(lang)!, foil));
			}
			return result;
		}
	};
}
