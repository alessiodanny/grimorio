import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
	oracleCards,
	printings,
	priceSnapshots,
	type NewOracleCard,
	type NewPrinting
} from '../../src/lib/server/db/schema';
import { withTestDb } from './setup';

const ORACLE_ID = '11111111-1111-4111-8111-111111111111';

const oracleCard = (overrides: Partial<NewOracleCard> = {}): NewOracleCard => ({
	oracleId: ORACLE_ID,
	name: 'Lightning Bolt',
	manaCost: '{R}',
	cmc: 1,
	typeLine: 'Instant',
	oracleText: 'Lightning Bolt deals 3 damage to any target.',
	colors: ['R'],
	colorIdentity: ['R'],
	keywords: [],
	layout: 'normal',
	legalities: { modern: 'legal' },
	reserved: false,
	data: {},
	...overrides
});

const printing = (id: string, overrides: Partial<NewPrinting> = {}): NewPrinting => ({
	id,
	oracleId: ORACLE_ID,
	setCode: 'lea',
	collectorNumber: '161',
	lang: 'en',
	rarity: 'common',
	releasedAt: '1993-08-05',
	imageUris: [{ small: 's', normal: 'n', large: 'l', art_crop: 'a' }],
	finishes: ['nonfoil'],
	promo: false,
	digital: false,
	fullArt: false,
	textless: false,
	highresImage: true,
	data: {},
	...overrides
});

describe('database schema', () => {
	it('creates all tables on migrate', async () => {
		await withTestDb(async ({ db }) => {
			const rows = await db.execute<{ table_name: string }>(
				sql`SELECT table_name FROM information_schema.tables
					WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`
			);
			const names = rows.map((r) => r.table_name);
			expect(names).toEqual(
				expect.arrayContaining([
					'oracle_cards',
					'printings',
					'sets',
					'rulings',
					'price_snapshots',
					'import_runs'
				])
			);
		});
	});

	it('partitions price_snapshots by range on date', async () => {
		await withTestDb(async ({ db }) => {
			const rows = await db.execute<{ partstrat: string }>(
				sql`SELECT partstrat FROM pg_partitioned_table WHERE partrelid = 'price_snapshots'::regclass`
			);
			expect(rows.map((r) => r.partstrat)).toEqual(['r']);
		});
	});

	it('rejects a price snapshot with no partition for its date, accepts it once created', async () => {
		await withTestDb(async ({ db }) => {
			const snapshot = {
				printingId: '22222222-2222-4222-8222-222222222222',
				date: '2026-10-26',
				eur: '1.23'
			};
			// 23514 = check_violation: "no partition of relation found for row"
			await expect(db.insert(priceSnapshots).values(snapshot)).rejects.toMatchObject({
				cause: { code: '23514' }
			});

			await db.execute(
				sql`CREATE TABLE price_snapshots_2026_10 PARTITION OF price_snapshots
					FOR VALUES FROM ('2026-10-01') TO ('2026-11-01')`
			);
			await db.insert(priceSnapshots).values(snapshot);
			const rows = await db.select().from(priceSnapshots);
			expect(rows).toEqual([
				{
					printingId: snapshot.printingId,
					date: '2026-10-26',
					eur: '1.23',
					eurFoil: null,
					usd: null,
					usdFoil: null,
					usdEtched: null,
					tix: null
				}
			]);
		});
	});

	it('has no foreign key from price_snapshots to printings', async () => {
		await withTestDb(async ({ db }) => {
			const rows = await db.execute(
				sql`SELECT 1 FROM pg_constraint
					WHERE contype = 'f' AND conrelid = 'price_snapshots'::regclass`
			);
			expect(rows.length).toBe(0);
		});
	});

	it('enforces unique (set_code, collector_number, lang) on printings', async () => {
		await withTestDb(async ({ db }) => {
			await db.insert(oracleCards).values(oracleCard());
			await db.insert(printings).values(printing('33333333-3333-4333-8333-333333333333'));
			const duplicate = db
				.insert(printings)
				.values(printing('44444444-4444-4444-8444-444444444444'));
			// drizzle wraps the driver error; the Postgres error is in `cause`
			await expect(duplicate).rejects.toMatchObject({
				cause: { code: '23505', constraint_name: 'printings_set_collector_lang_uq' }
			});
			// same set and number in another language is a different printing
			await db
				.insert(printings)
				.values(printing('55555555-5555-4555-8555-555555555555', { lang: 'it' }));
		});
	});

	it('requires printings.oracle_id to reference an existing oracle card', async () => {
		await withTestDb(async ({ db }) => {
			await expect(
				db.insert(printings).values(printing('66666666-6666-4666-8666-666666666666'))
			).rejects.toMatchObject({ cause: { code: '23503' } });
		});
	});

	it('round-trips numeric cmc, arrays, jsonb and dates', async () => {
		await withTestDb(async ({ db }) => {
			await db.insert(oracleCards).values(oracleCard({ cmc: 0.5, name: 'Little Girl' }));
			await db.insert(printings).values(printing('77777777-7777-4777-8777-777777777777'));
			const [card] = await db.select().from(oracleCards);
			const [p] = await db.select().from(printings);
			expect(card.cmc).toBe(0.5);
			expect(card.colors).toEqual(['R']);
			expect(card.legalities).toEqual({ modern: 'legal' });
			expect(p.releasedAt).toBe('1993-08-05');
			expect(p.imageUris).toEqual([{ small: 's', normal: 'n', large: 'l', art_crop: 'a' }]);
		});
	});
});
