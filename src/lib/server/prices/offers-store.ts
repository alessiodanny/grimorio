/**
 * The offers and sellers of the purchase optimizer in the nightly price job (spec fase 5 §4, §10).
 *
 * Offers go, one expansion at a time, into an `UNLOGGED` staging table; at the end of the CardTrader run,
 * in the transaction that stores the prices, the staging table replaces `cardtrader_offers` (renamed, not
 * copied: millions of rows) and the sellers are upserted. The table stays `UNLOGGED`: after a crash it is
 * empty until the next night, and it never needs to be in a backup. Shipping methods are read afterwards,
 * a few thousand sellers a night.
 */
import type postgres from 'postgres';
import { BATCH_SIZE } from '../import/staging.ts';
import type { CardTraderClient, CtBlueprint, CtProduct, CtSeller } from './cardtrader-client.ts';
import { selectOffers } from './cardtrader-offers.ts';
import { setCnLangKey, type PrintingKey } from './cardtrader.ts';
import { MIN_SHARE, SanityError } from './store.ts';

const STAGING = 'cardtrader_offers_next';

/** Drops the staging table if there is one (`IF EXISTS` would print a notice every night). */
async function dropStaging(sql: postgres.Sql): Promise<void> {
	const [{ found }] = await sql<{ found: boolean }[]>`
		SELECT to_regclass(${STAGING}) IS NOT NULL AS found`;
	if (found) await sql.unsafe(`DROP TABLE ${STAGING}`);
}
/** Sellers not seen for this many days are deleted. */
const SELLER_RETENTION_DAYS = 30;
/** Shipping methods older than this are read again. */
const SHIPPING_MAX_AGE_DAYS = 7;
/** Shipping requests a night (~6 minutes at 8 per second). */
export const SHIPPING_PER_RUN = 3000;

export interface OfferCollector {
	/** Maps the offers of one expansion's products and writes them to the staging table. */
	add(
		blueprints: CtBlueprint[],
		products: Map<number, CtProduct[]>,
		filter: { lang: string; language: string; foil: boolean }
	): Promise<void>;
	sellers: Map<number, CtSeller & { zero: boolean }>;
	rows(): number;
}

/** Drops what a previous, interrupted run left, and creates an empty staging table. */
export async function startOffers(
	sql: postgres.Sql,
	printingsById: Map<string, PrintingKey>,
	printingBySetCnLang: Map<string, string>
): Promise<OfferCollector> {
	await dropStaging(sql);
	await sql.unsafe(
		`CREATE UNLOGGED TABLE ${STAGING} (LIKE cardtrader_offers INCLUDING DEFAULTS INCLUDING CONSTRAINTS)`
	);
	const sellers = new Map<number, CtSeller & { zero: boolean }>();
	let rows = 0;
	return {
		sellers,
		rows: () => rows,
		async add(blueprints, products, { lang, language, foil }) {
			const byId = new Map(blueprints.map((b) => [b.id, b]));
			const batch: Record<string, string | number | boolean>[] = [];
			for (const [blueprintId, list] of products) {
				const scryfallId = byId.get(blueprintId)?.scryfallId;
				const anchor = scryfallId ? printingsById.get(scryfallId) : undefined;
				const printingId = anchor
					? printingBySetCnLang.get(setCnLangKey(anchor.set, anchor.cn, lang))
					: undefined;
				if (!printingId) continue;
				for (const o of selectOffers(list, { language, foil })) {
					batch.push({
						printing_id: printingId,
						foil,
						seller_id: o.seller.id,
						condition: o.condition,
						price: o.price,
						quantity: o.quantity,
						blueprint_id: blueprintId
					});
				}
				for (const p of list) {
					if (!p.seller) continue;
					const seen = sellers.get(p.seller.id);
					// Zero is a property of the seller: any offer through it is enough
					if (!seen) sellers.set(p.seller.id, { ...p.seller, zero: p.zero });
					else if (p.zero) seen.zero = true;
				}
			}
			for (let i = 0; i < batch.length; i += BATCH_SIZE) {
				await sql`INSERT INTO ${sql(STAGING)} ${sql(batch.slice(i, i + BATCH_SIZE))}`;
			}
			rows += batch.length;
		}
	};
}

/**
 * Inside the prices transaction: sanity check against yesterday, the staging table becomes
 * `cardtrader_offers`, the sellers with offers are upserted and the long gone ones deleted.
 * Only sellers in the European Union are kept (those with stored offers).
 */
export async function finishOffers(
	tx: postgres.TransactionSql,
	collector: OfferCollector,
	today: string
): Promise<{ offers: number; sellers: number }> {
	const [{ n: previous }] = await tx<{ n: number }[]>`
		SELECT count(*)::int AS n FROM cardtrader_offers`;
	const rows = collector.rows();
	if (previous > 0 && rows < previous * MIN_SHARE) {
		throw new SanityError(
			`Controllo di sanità: ${rows} offerte CardTrader contro ${previous} di ieri`
		);
	}
	await tx.unsafe(`CREATE INDEX ${STAGING}_printing_idx ON ${STAGING} (printing_id, foil)`);
	await tx.unsafe('DROP TABLE cardtrader_offers');
	await tx.unsafe(`ALTER TABLE ${STAGING} RENAME TO cardtrader_offers`);
	await tx.unsafe(`ALTER INDEX ${STAGING}_printing_idx RENAME TO cardtrader_offers_printing_idx`);

	const withOffers = new Set(
		(await tx<{ id: number }[]>`SELECT DISTINCT seller_id AS id FROM cardtrader_offers`).map(
			(r) => r.id
		)
	);
	const sellers = [...collector.sellers.values()]
		.filter((s) => withOffers.has(s.id))
		.map((s) => ({
			id: s.id,
			username: s.username,
			country: s.country,
			pro: s.pro,
			zero: s.zero,
			seen_on: today
		}));
	for (let i = 0; i < sellers.length; i += BATCH_SIZE) {
		await tx`
			INSERT INTO cardtrader_sellers ${tx(sellers.slice(i, i + BATCH_SIZE))}
			ON CONFLICT (id) DO UPDATE SET username = EXCLUDED.username, country = EXCLUDED.country,
				pro = EXCLUDED.pro, zero = EXCLUDED.zero, seen_on = EXCLUDED.seen_on`;
	}
	await tx`
		DELETE FROM cardtrader_sellers
		WHERE seen_on < ${today}::date - ${SELLER_RETENTION_DAYS}::int`;
	return { offers: rows, sellers: sellers.length };
}

/** Throws away the staging table of a run that did not get to `finishOffers`. */
export async function abandonOffers(sql: postgres.Sql): Promise<void> {
	await dropStaging(sql);
}

/**
 * Reads the shipping methods of the sellers seen today whose methods are missing or older than 7 days,
 * oldest first, at most `limit`. A failure is counted and retried another night; it never fails the job.
 */
export async function refreshShipping(
	sql: postgres.Sql,
	client: CardTraderClient,
	today: string,
	opts: { limit?: number; concurrency: number }
): Promise<{ read: number; failed: number }> {
	const due = await sql<{ id: number; username: string }[]>`
		SELECT id, username FROM cardtrader_sellers
		WHERE seen_on = ${today}
			AND (shipping_checked_at IS NULL
				OR shipping_checked_at < now() - make_interval(days => ${SHIPPING_MAX_AGE_DAYS}))
		ORDER BY shipping_checked_at NULLS FIRST, id
		LIMIT ${opts.limit ?? SHIPPING_PER_RUN}`;
	let read = 0;
	let failed = 0;
	const queue = [...due];
	async function worker() {
		while (queue.length > 0) {
			const seller = queue.shift()!;
			try {
				const methods = await client.shippingMethods(seller.username);
				await sql`
					UPDATE cardtrader_sellers
					SET shipping = ${JSON.stringify(methods)}::jsonb, shipping_checked_at = now()
					WHERE id = ${seller.id}`;
				read++;
			} catch {
				failed++;
			}
		}
	}
	await Promise.all(Array.from({ length: Math.max(1, opts.concurrency) }, worker));
	return { read, failed };
}
