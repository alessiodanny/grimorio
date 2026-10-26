import {
	boolean,
	date,
	index,
	integer,
	jsonb,
	numeric,
	pgTable,
	serial,
	text,
	timestamp,
	uniqueIndex,
	uuid
} from 'drizzle-orm/pg-core';

export type LegalityStatus = 'legal' | 'not_legal' | 'banned' | 'restricted';

/** Image URLs of one card face. Single-face cards have exactly one element. */
export type FaceImageUris = { small: string; normal: string; large: string; art_crop: string };

export type ImportStatus = 'running' | 'succeeded' | 'failed' | 'skipped';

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
	bulkUpdatedAt: jsonb('bulk_updated_at').$type<Record<string, string>>(),
	counts: jsonb('counts').$type<Record<string, number>>(),
	error: text('error')
});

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
