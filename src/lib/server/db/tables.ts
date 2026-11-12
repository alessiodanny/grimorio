import { sql } from 'drizzle-orm';
import type { Condition, Finish } from '../../collection/types.ts';
import type { ShippingMethod } from '../../buy/types.ts';
import { DECK_TAGS, MAX_DECK_TAGS, type DeckTag } from '../../deck/tags.ts';
import type { Board } from '../../deck/types.ts';
import {
	bigint,
	bigserial,
	boolean,
	check,
	date,
	index,
	integer,
	jsonb,
	numeric,
	pgTable,
	primaryKey,
	real,
	serial,
	smallint,
	text,
	timestamp,
	unique,
	uniqueIndex,
	uuid
} from 'drizzle-orm/pg-core';

export type LegalityStatus = 'legal' | 'not_legal' | 'banned' | 'restricted';

/** Image URLs of one card face. Single-face cards have exactly one element. */
export type FaceImageUris = { small: string; normal: string; large: string; art_crop: string };

export type ImportStatus = 'running' | 'succeeded' | 'failed' | 'skipped';

/** Fonti dei prezzi della fase 2; `scryfall` è l'import della fase 1. */
export type PriceSource = 'cardmarket' | 'cardtrader';
export type RunKind = 'scryfall' | PriceSource;

export const oracleCards = pgTable('oracle_cards', {
	oracleId: uuid('oracle_id').primaryKey(),
	name: text('name').notNull(),
	manaCost: text('mana_cost'),
	// numeric(mode number): cmc can be fractional (e.g. 0.5, 1000000 for un-cards)
	cmc: numeric('cmc', { mode: 'number' }).notNull(),
	typeLine: text('type_line').notNull(),
	oracleText: text('oracle_text'),
	colors: text('colors').array().notNull(),
	colorIdentity: text('color_identity').array().notNull(),
	keywords: text('keywords').array().notNull(),
	power: text('power'),
	toughness: text('toughness'),
	loyalty: text('loyalty'),
	defense: text('defense'),
	layout: text('layout').notNull(),
	cardFaces: jsonb('card_faces').$type<unknown[]>(),
	legalities: jsonb('legalities').$type<Record<string, LegalityStatus>>().notNull(),
	reserved: boolean('reserved').notNull(),
	edhrecRank: integer('edhrec_rank'),
	// Scryfall hides these cards unless include:extras
	contentWarning: boolean('content_warning').notNull().default(false),
	data: jsonb('data').$type<Record<string, unknown>>().notNull()
});

export const printings = pgTable(
	'printings',
	{
		id: uuid('id').primaryKey(),
		oracleId: uuid('oracle_id')
			.notNull()
			.references(() => oracleCards.oracleId),
		setCode: text('set_code').notNull(),
		collectorNumber: text('collector_number').notNull(),
		lang: text('lang').notNull(),
		rarity: text('rarity').notNull(),
		releasedAt: date('released_at', { mode: 'string' }).notNull(),
		artist: text('artist'),
		printedName: text('printed_name'),
		printedTypeLine: text('printed_type_line'),
		printedText: text('printed_text'),
		// Always an array of per-face objects (one element for single-face cards).
		imageUris: jsonb('image_uris').$type<FaceImageUris[]>(),
		finishes: text('finishes').array().notNull(),
		promo: boolean('promo').notNull(),
		digital: boolean('digital').notNull(),
		fullArt: boolean('full_art').notNull(),
		textless: boolean('textless').notNull(),
		highresImage: boolean('highres_image').notNull(),
		cardmarketId: integer('cardmarket_id'),
		tcgplayerId: integer('tcgplayer_id'),
		promoTypes: text('promo_types').array().notNull().default([]),
		booster: boolean('booster').notNull().default(false),
		// Alternate in-universe name (Godzilla series, crossovers): name search matches it
		flavorName: text('flavor_name'),
		data: jsonb('data').$type<Record<string, unknown>>().notNull()
	},
	(t) => [
		index('printings_oracle_id_idx').on(t.oracleId),
		index('printings_set_code_idx').on(t.setCode),
		uniqueIndex('printings_set_collector_lang_uq').on(t.setCode, t.collectorNumber, t.lang)
	]
);

/**
 * Il giorno in cui l'import ha visto ogni oracle per la prima volta (spec fase 10 §9): le carte nuove
 * delle ricerche salvate. NULL: c'era già al primo avvio. Nessuna FK: l'import riscrive `oracle_cards`.
 */
export const oracleFirstSeen = pgTable('oracle_first_seen', {
	oracleId: uuid('oracle_id').primaryKey(),
	firstSeen: date('first_seen', { mode: 'string' }),
	/**
	 * Cresce a ogni carta registrata: le ricerche salvate ricordano fin dove hanno guardato con questo
	 * numero, non con una data (un import rifatto a mano dopo il controllo non perde carte).
	 */
	seq: bigserial('seq', { mode: 'number' }).notNull()
});

export const sets = pgTable('sets', {
	code: text('code').primaryKey(),
	name: text('name').notNull(),
	setType: text('set_type').notNull(),
	releasedAt: date('released_at', { mode: 'string' }),
	cardCount: integer('card_count').notNull(),
	iconSvgUri: text('icon_svg_uri'),
	parentSetCode: text('parent_set_code'),
	data: jsonb('data').$type<Record<string, unknown>>().notNull()
});

export const rulings = pgTable(
	'rulings',
	{
		id: serial('id').primaryKey(),
		oracleId: uuid('oracle_id')
			.notNull()
			.references(() => oracleCards.oracleId),
		source: text('source').notNull(),
		publishedAt: date('published_at', { mode: 'string' }).notNull(),
		comment: text('comment').notNull()
	},
	(t) => [index('rulings_oracle_id_idx').on(t.oracleId)]
);

export const importRuns = pgTable('import_runs', {
	id: serial('id').primaryKey(),
	startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
	finishedAt: timestamp('finished_at', { withTimezone: true }),
	status: text('status').$type<ImportStatus>().notNull(),
	kind: text('kind').$type<RunKind>().notNull().default('scryfall'),
	bulkUpdatedAt: jsonb('bulk_updated_at').$type<Record<string, string>>(),
	counts: jsonb('counts').$type<Record<string, number>>(),
	error: text('error')
});

/**
 * Prezzi Cardmarket di oggi, dalla price guide (spec fase 2 §5.1), in centesimi di euro.
 * Un prodotto copre tutte le lingue di una stampa: si collega a `printings.cardmarket_id`.
 * Storico in `cardmarket_price_history` (partizionata, vedi `prices.ts`).
 */
export const cardmarketPricesCurrent = pgTable('cardmarket_prices_current', {
	idProduct: integer('id_product').primaryKey(),
	low: integer('low'),
	trend: integer('trend'),
	avg30: integer('avg30'),
	lowFoil: integer('low_foil'),
	trendFoil: integer('trend_foil'),
	avg30Foil: integer('avg30_foil'),
	date: date('date', { mode: 'string' }).notNull()
});

/**
 * Prezzi CardTrader di oggi per stampa Scryfall (già nella lingua giusta) e foil, in centesimi di
 * euro: minimo NM o migliore, minimo con CardTrader Zero, offerte ammesse tra le 25 più economiche.
 * Nessuna foreign key verso `printings`, che l'import riscrive ogni giorno.
 */
export const cardtraderPricesCurrent = pgTable(
	'cardtrader_prices_current',
	{
		printingId: uuid('printing_id').notNull(),
		foil: boolean('foil').notNull(),
		min: integer('min'),
		minZero: integer('min_zero'),
		count: smallint('count').notNull(),
		blueprintId: integer('blueprint_id').notNull(),
		date: date('date', { mode: 'string' }).notNull()
	},
	(t) => [primaryKey({ columns: [t.printingId, t.foil] })]
);

/**
 * Tendenza a 30 giorni di ogni stampa e finitura (fase 10 §4.1), riscritta ogni notte dal job dei
 * prezzi: la stessa di `priceTrendOf` sulla pagina carta, per le liste. Solo le stampe che ne hanno
 * una; nessuna foreign key, come le altre tabelle dei prezzi.
 */
export const priceTrends = pgTable(
	'price_trends',
	{
		printingId: uuid('printing_id').notNull(),
		foil: boolean('foil').notNull(),
		change: real('change').notNull(),
		days: smallint('days').notNull(),
		source: text('source').notNull(),
		date: date('date', { mode: 'string' }).notNull()
	},
	(t) => [
		primaryKey({ columns: [t.printingId, t.foil] }),
		check('price_trends_source', sql`${t.source} IN ('cardmarket', 'cardtrader')`)
	]
);

/** Blueprint CardTrader (una stampa, tutte le lingue), riscritti a ogni giro del job. */
export const cardtraderBlueprints = pgTable('cardtrader_blueprints', {
	id: integer('id').primaryKey(),
	expansionId: integer('expansion_id').notNull(),
	scryfallId: uuid('scryfall_id'),
	name: text('name').notNull(),
	version: text('version'),
	cardMarketIds: integer('card_market_ids').array().notNull().default([])
});

/**
 * Offerte CardTrader dei venditori UE per l'ottimizzatore d'acquisto (spec fase 5 §4.1), riscritte ogni notte:
 * niente storico, escluse dai backup. Condizione: 0 Mint, 1 Near Mint, 2 Slightly Played, 3 Moderately
 * Played, 4 Played, 5 Poor. Nessuna foreign key: stampe e venditori si riscrivono.
 */
export const cardtraderOffers = pgTable(
	'cardtrader_offers',
	{
		printingId: uuid('printing_id').notNull(),
		foil: boolean('foil').notNull(),
		sellerId: integer('seller_id').notNull(),
		condition: smallint('condition').notNull(),
		price: integer('price').notNull(),
		quantity: smallint('quantity').notNull(),
		blueprintId: integer('blueprint_id').notNull()
	},
	(t) => [index('cardtrader_offers_printing_idx').on(t.printingId, t.foil)]
);

/**
 * Venditori CardTrader (spec fase 5 §4.2): aggiornati a ogni giro, cancellati dopo 30 giorni senza offerte.
 * I metodi di spedizione (`ShippingMethod[]`) si rileggono a rotazione; `null` finché non letti.
 */
export const cardtraderSellers = pgTable('cardtrader_sellers', {
	id: integer('id').primaryKey(),
	username: text('username').notNull(),
	country: text('country').notNull(),
	pro: boolean('pro').notNull(),
	zero: boolean('zero').notNull(),
	shipping: jsonb('shipping').$type<ShippingMethod[]>(),
	shippingCheckedAt: timestamp('shipping_checked_at', { withTimezone: true }),
	seenOn: date('seen_on', { mode: 'string' }).notNull()
});

/** Stati di una traduzione in linguaggio naturale (spec fase 3 §3.1). */
export type NlStatus =
	'ok' | 'unsupported' | 'invalid' | 'limited' | 'budget' | 'disabled' | 'error';

/**
 * Registro della ricerca in linguaggio naturale (spec fase 3 §5.1): una riga per frase, anche dalla
 * cache. Nessun IP né altro dato del visitatore. Si conserva 180 giorni.
 */
export const nlRequests = pgTable(
	'nl_requests',
	{
		id: bigserial('id', { mode: 'number' }).primaryKey(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		text: text('text').notNull(),
		locale: text('locale').notNull(),
		status: text('status').$type<NlStatus>().notNull(),
		query: text('query'),
		cached: boolean('cached').notNull(),
		model: text('model'),
		promptVersion: text('prompt_version'),
		attempts: smallint('attempts').notNull().default(0),
		inputTokens: integer('input_tokens').notNull().default(0),
		cacheReadTokens: integer('cache_read_tokens').notNull().default(0),
		cacheWriteTokens: integer('cache_write_tokens').notNull().default(0),
		outputTokens: integer('output_tokens').notNull().default(0),
		costUsd: numeric('cost_usd', { precision: 10, scale: 6, mode: 'number' }).notNull().default(0),
		latencyMs: integer('latency_ms').notNull().default(0),
		resultCount: integer('result_count')
	},
	(t) => [index('nl_requests_created_at_idx').on(t.createdAt)]
);

/** Traduzioni già fatte (spec fase 3 §5.2), valide 7 giorni; solo `ok` e `unsupported`. */
export const nlCache = pgTable(
	'nl_cache',
	{
		normalizedText: text('normalized_text').notNull(),
		locale: text('locale').notNull(),
		model: text('model').notNull(),
		promptVersion: text('prompt_version').notNull(),
		status: text('status').$type<'ok' | 'unsupported'>().notNull(),
		query: text('query').notNull(),
		explanation: text('explanation').notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		hits: integer('hits').notNull().default(0)
	},
	(t) => [primaryKey({ columns: [t.normalizedText, t.locale, t.model, t.promptVersion] })]
);

/** Esito di una lettura della scansione (spec fase 10 parte H §4). */
export type ScanStatus = 'recognized' | 'uncertain' | 'unrecognized' | 'error';

/**
 * Registro della scansione delle carte (spec fase 10 parte H §4): una riga per lettura, per il budget
 * del giorno e le statistiche. Né foto né utente. Si conserva 180 giorni.
 */
export const scanRequests = pgTable(
	'scan_requests',
	{
		id: bigserial('id', { mode: 'number' }).primaryKey(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		status: text('status').$type<ScanStatus>().notNull(),
		model: text('model').notNull(),
		promptVersion: text('prompt_version'),
		inputTokens: integer('input_tokens').notNull().default(0),
		outputTokens: integer('output_tokens').notNull().default(0),
		costUsd: numeric('cost_usd', { precision: 10, scale: 6, mode: 'number' }).notNull().default(0),
		latencyMs: integer('latency_ms').notNull().default(0),
		matchMs: integer('match_ms').notNull().default(0)
	},
	(t) => [index('scan_requests_created_at_idx').on(t.createdAt)]
);

/**
 * Account (spec fase 4 §5.1). Nessuna email, IP o user agent. Tutto dipende da `users` con `ON DELETE
 * CASCADE`: cancellare l'utente cancella provider, sessioni e deck (§8).
 */
export const users = pgTable(
	'users',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		displayName: text('display_name').notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
		/** Fase 10 §7.5: i tipi di avviso; spenti, non se ne creano (e non si accumulano). */
		alertsWishlist: boolean('alerts_wishlist').notNull().default(true),
		alertsSearches: boolean('alerts_searches').notNull().default(true),
		/** Il giorno dell'ultima push: al massimo una al giorno (§7.2). */
		lastPushOn: date('last_push_on', { mode: 'string' })
	},
	(t) => [check('users_display_name_len', sql`char_length(${t.displayName}) BETWEEN 1 AND 40`)]
);

/**
 * Foto lette oggi da ogni persona (spec fase 10 parte H §4: 300 al giorno). Solo il giorno in corso:
 * il job notturno cancella i giorni passati.
 */
export const scanUsage = pgTable(
	'scan_usage',
	{
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		day: date('day', { mode: 'string' }).notNull(),
		count: integer('count').notNull()
	},
	(t) => [primaryKey({ columns: [t.userId, t.day] })]
);

/** Un provider OAuth collegato a un utente: al più uno per provider. */
export const accounts = pgTable(
	'accounts',
	{
		provider: text('provider').notNull(),
		providerUserId: text('provider_user_id').notNull(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		primaryKey({ columns: [t.provider, t.providerUserId] }),
		uniqueIndex('accounts_user_provider_uq').on(t.userId, t.provider)
	]
);

/** Sessioni: `id` è lo SHA-256 (hex) del token del cookie, mai il token. */
export const sessions = pgTable(
	'sessions',
	{
		id: text('id').primaryKey(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		index('sessions_user_id_idx').on(t.userId),
		index('sessions_expires_at_idx').on(t.expiresAt)
	]
);

export type DeckVisibility = 'private' | 'public';
/** Riquadri di un deck: il tipo vive nel modulo puro dei deck, condiviso col browser. */
export type { Board };

/** Deck (§5.1): `id` di 10 caratteri base62 casuali, anche nell'URL pubblico. */
export const decks = pgTable(
	'decks',
	{
		id: text('id').primaryKey(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		format: text('format'),
		description: text('description').notNull().default(''),
		visibility: text('visibility').$type<DeckVisibility>().notNull().default('private'),
		coverOracleId: uuid('cover_oracle_id'),
		/** Fase 12: strategie scelte dall'autore, dalla lista di `src/lib/deck/tags.ts`. */
		tags: text('tags')
			.array()
			.$type<DeckTag[]>()
			.notNull()
			.default(sql`'{}'::text[]`),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		index('decks_user_updated_idx').on(t.userId, t.updatedAt),
		index('decks_visibility_updated_idx').on(t.visibility, t.updatedAt),
		check('decks_id_format', sql`${t.id} ~ '^[0-9A-Za-z]{10}$'`),
		check('decks_name_len', sql`char_length(${t.name}) BETWEEN 1 AND 100`),
		check('decks_description_len', sql`char_length(${t.description}) <= 5000`),
		check('decks_visibility', sql`${t.visibility} IN ('private', 'public')`),
		check(
			'decks_tags',
			sql`cardinality(${t.tags}) <= ${sql.raw(String(MAX_DECK_TAGS))} AND ${t.tags} <@ ARRAY[${sql.raw(DECK_TAGS.map((tag) => `'${tag}'`).join(', '))}]::text[]`
		)
	]
);

/**
 * Carte di un deck. Niente chiavi esterne verso `oracle_cards`/`printings`: l'import di Scryfall le
 * svuota e le riempie (§5). `card_name` serve se la carta sparisce e per l'export.
 */
export const deckCards = pgTable(
	'deck_cards',
	{
		deckId: text('deck_id')
			.notNull()
			.references(() => decks.id, { onDelete: 'cascade' }),
		board: text('board').$type<Board>().notNull(),
		oracleId: uuid('oracle_id').notNull(),
		printingId: uuid('printing_id'),
		cardName: text('card_name').notNull(),
		quantity: smallint('quantity').notNull(),
		/** Carta chiave della mano di prova (fase 10 §6.3): solo nel main, al massimo 5 per deck. */
		isKey: boolean('is_key').notNull().default(false),
		addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		primaryKey({ columns: [t.deckId, t.board, t.oracleId] }),
		check('deck_cards_board', sql`${t.board} IN ('commander', 'main', 'side', 'maybe')`),
		check('deck_cards_quantity', sql`${t.quantity} BETWEEN 1 AND 250`)
	]
);

/**
 * Valore di ogni collezione, salvato ogni notte dal job dei prezzi (fase 10 §5, la linea «Valore
 * reale»): trend Cardmarket della finitura × copie, come `itemValue`. Parte dal rilascio; chi
 * svuota la collezione ha 0.
 */
export const collectionValueDaily = pgTable(
	'collection_value_daily',
	{
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		date: date('date', { mode: 'string' }).notNull(),
		valueCents: bigint('value_cents', { mode: 'number' }).notNull(),
		copies: integer('copies').notNull(),
		/** Copies without a Cardmarket price. */
		missing: integer('missing').notNull()
	},
	(t) => [primaryKey({ columns: [t.userId, t.date] })]
);

/**
 * Collezione (spec fase 4 §5.2): una riga per stampa, finitura, lingua e condizione. Nessuna chiave verso le
 * carte (l'import di Scryfall le riscrive); `card_name` per le carte che spariscono, `oracle_id` per il
 * confronto con i deck.
 */
export const collectionItems = pgTable(
	'collection_items',
	{
		id: bigserial('id', { mode: 'number' }).primaryKey(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		printingId: uuid('printing_id').notNull(),
		oracleId: uuid('oracle_id').notNull(),
		cardName: text('card_name').notNull(),
		finish: text('finish').$type<Finish>().notNull(),
		lang: text('lang').notNull(),
		condition: text('condition').$type<Condition>().notNull().default('NM'),
		quantity: integer('quantity').notNull(),
		addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		uniqueIndex('collection_items_key_uq').on(
			t.userId,
			t.printingId,
			t.finish,
			t.lang,
			t.condition
		),
		index('collection_items_user_oracle_idx').on(t.userId, t.oracleId),
		check('collection_items_finish', sql`${t.finish} IN ('nonfoil', 'foil', 'etched')`),
		check('collection_items_condition', sql`${t.condition} IN ('M', 'NM', 'SP', 'MP', 'PL', 'PO')`),
		check('collection_items_lang', sql`${t.lang} ~ '^[a-z]{2,3}$'`),
		check('collection_items_quantity', sql`${t.quantity} BETWEEN 1 AND 9999`)
	]
);

/**
 * Lista dei desideri (spec fase 10 §8): una riga per carta, stampa (NULL: qualsiasi stampa) e finitura,
 * con le soglie facoltative e lo stato dell'avviso. `triggered_at` è l'ultima volta che una soglia è
 * scattata: il centro avvisi della parte E parte da lì.
 */
export const wishlistItems = pgTable(
	'wishlist_items',
	{
		id: serial('id').primaryKey(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		oracleId: uuid('oracle_id').notNull(),
		printingId: uuid('printing_id'),
		foil: boolean('foil').notNull(),
		cardName: text('card_name').notNull(),
		belowCents: integer('below_cents'),
		dropPercent: smallint('drop_percent'),
		/** Prezzo CardTrader all'aggiunta, o il primo comparso dopo: la base del calo in percentuale. */
		baseCents: integer('base_cents'),
		/** L'ultimo controllo notturno. */
		priceCents: integer('price_cents'),
		priceDate: date('price_date', { mode: 'string' }),
		triggered: boolean('triggered').notNull().default(false),
		triggeredAt: timestamp('triggered_at', { withTimezone: true }),
		/** Lo scatto già trasformato in avviso (fase 10 §7): uguale a `triggered_at` dopo il passo degli avvisi. */
		notifiedAt: timestamp('notified_at', { withTimezone: true }),
		addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		unique('wishlist_items_key_uq')
			.on(t.userId, t.oracleId, t.printingId, t.foil)
			.nullsNotDistinct(),
		check('wishlist_items_below', sql`${t.belowCents} > 0`),
		check('wishlist_items_drop', sql`${t.dropPercent} BETWEEN 1 AND 90`)
	]
);

export type WishlistRow = typeof wishlistItems.$inferSelect;

/** Una carta nuova trovata da una ricerca salvata, per l'elenco con i link (fase 10 §9). */
export type NewCardRef = { oracleId: string; name: string; set: string; cn: string; lang: string };

/**
 * Ricerche salvate (spec fase 10 §9): la sintassi già tradotta, un nome, l'avviso delle carte nuove.
 * `checked_seq`: le carte registrate fino a quel numero sono già state guardate. Le carte nuove
 * trovate restano finché la persona non le segna come viste; `new_at` è l'ultima volta che ne sono
 * state trovate (il centro avvisi della parte E parte da lì).
 */
export const savedSearches = pgTable(
	'saved_searches',
	{
		id: serial('id').primaryKey(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		query: text('query').notNull(),
		alert: boolean('alert').notNull().default(false),
		/** Le carte con `oracle_first_seen.seq` fino a questo numero sono già state guardate. */
		checkedSeq: bigint('checked_seq', { mode: 'number' }).notNull().default(0),
		newCount: integer('new_count').notNull().default(0),
		newCards: jsonb('new_cards').$type<NewCardRef[]>().notNull().default([]),
		newAt: timestamp('new_at', { withTimezone: true }),
		/** Quante delle carte nuove sono già in un avviso (fase 10 §7). */
		notifiedCount: integer('notified_count').notNull().default(0),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		index('saved_searches_user_idx').on(t.userId),
		check('saved_searches_name_len', sql`char_length(${t.name}) BETWEEN 1 AND 60`),
		check('saved_searches_query_len', sql`char_length(${t.query}) BETWEEN 1 AND 1000`)
	]
);

export type SavedSearchRow = typeof savedSearches.$inferSelect;

/** What an alert says (fase 10 §7): the page renders it in the reader's language. */
export type NotificationPayload =
	| {
			kind: 'wishlist';
			wishId: number;
			name: string;
			priceCents: number;
			anyPrinting: boolean;
			set: string | null;
			cn: string | null;
	  }
	| { kind: 'search'; searchId: number; name: string; count: number; cards: NewCardRef[] };

/** Il centro avvisi (spec fase 10 §7.1): uno per evento; si tengono 90 giorni. */
export const notifications = pgTable(
	'notifications',
	{
		id: bigserial('id', { mode: 'number' }).primaryKey(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		kind: text('kind').$type<NotificationPayload['kind']>().notNull(),
		payload: jsonb('payload').$type<NotificationPayload>().notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		readAt: timestamp('read_at', { withTimezone: true }),
		/** Già in una push (§7.2): un avviso fatto dopo la push del giorno va in quella del giorno dopo. */
		pushedAt: timestamp('pushed_at', { withTimezone: true })
	},
	(t) => [
		index('notifications_user_created_idx').on(t.userId, t.createdAt),
		check('notifications_kind', sql`${t.kind} IN ('wishlist', 'search')`)
	]
);

export type NotificationRow = typeof notifications.$inferSelect;

/**
 * Le iscrizioni Web Push (spec fase 10 §7.2), una per dispositivo: l'indirizzo e le chiavi che il browser
 * dà, e la lingua della pagina che le ha attivate. Nessun user agent.
 */
export const pushSubscriptions = pgTable('push_subscriptions', {
	id: serial('id').primaryKey(),
	userId: uuid('user_id')
		.notNull()
		.references(() => users.id, { onDelete: 'cascade' }),
	endpoint: text('endpoint').notNull().unique(),
	p256dh: text('p256dh').notNull(),
	auth: text('auth').notNull(),
	locale: text('locale').notNull(),
	createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
});

export type CollectionItemRow = typeof collectionItems.$inferSelect;
export type NewCollectionItem = typeof collectionItems.$inferInsert;

export type UserRow = typeof users.$inferSelect;
export type SessionRow = typeof sessions.$inferSelect;
export type DeckRow = typeof decks.$inferSelect;
export type NewDeck = typeof decks.$inferInsert;
export type DeckCardRow = typeof deckCards.$inferSelect;
export type NewDeckCard = typeof deckCards.$inferInsert;

export type FeedbackKind = 'idea' | 'problem' | 'other';
export type FeedbackStatus = 'new' | 'read' | 'done';

/**
 * Proposte e segnalazioni (spec fase 8 §3): anche senza account; nessun indirizzo IP. Cancellate con
 * l'account e, comunque, dopo 12 mesi.
 */
export const feedback = pgTable(
	'feedback',
	{
		id: serial('id').primaryKey(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		kind: text('kind').$type<FeedbackKind>().notNull(),
		message: text('message').notNull(),
		contact: text('contact'),
		page: text('page'),
		locale: text('locale').notNull(),
		userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
		status: text('status').$type<FeedbackStatus>().notNull().default('new')
	},
	(t) => [
		index('feedback_created_at_idx').on(t.createdAt),
		check('feedback_kind', sql`${t.kind} IN ('idea', 'problem', 'other')`),
		check('feedback_status', sql`${t.status} IN ('new', 'read', 'done')`),
		check('feedback_locale', sql`${t.locale} IN ('it', 'en')`),
		check('feedback_message_len', sql`char_length(${t.message}) BETWEEN 1 AND 2000`),
		check('feedback_contact_len', sql`char_length(${t.contact}) <= 200`),
		check(
			'feedback_page',
			sql`char_length(${t.page}) <= 300 AND ${t.page} LIKE '/%' AND ${t.page} NOT LIKE '//%'`
		)
	]
);
export type FeedbackRow = typeof feedback.$inferSelect;

/**
 * Numeri d'uso (spec fase 11 §3): quante volte, per giorno e metrica (`page:card`, `search`, `bots`…).
 * Nient'altro: nessun riferimento a chi, né a quale pagina precisa.
 */
export const usageDaily = pgTable(
	'usage_daily',
	{
		date: date('date', { mode: 'string' }).notNull(),
		metric: text('metric').notNull(),
		count: integer('count').notNull()
	},
	(t) => [
		primaryKey({ columns: [t.date, t.metric] }),
		check('usage_daily_count', sql`${t.count} >= 0`)
	]
);

export type OracleCardRow = typeof oracleCards.$inferSelect;
export type NewOracleCard = typeof oracleCards.$inferInsert;
export type PrintingRow = typeof printings.$inferSelect;
export type NewPrinting = typeof printings.$inferInsert;
export type SetRow = typeof sets.$inferSelect;
export type NewSet = typeof sets.$inferInsert;
export type RulingRow = typeof rulings.$inferSelect;
export type NewRuling = typeof rulings.$inferInsert;
export type ImportRunRow = typeof importRuns.$inferSelect;
export type NewImportRun = typeof importRuns.$inferInsert;
