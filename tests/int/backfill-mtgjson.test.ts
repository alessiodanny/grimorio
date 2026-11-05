import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { beforeEach, describe, expect, it } from 'vitest';
import { ensureMonthPartitions } from '../../src/lib/server/import/partitions.ts';
import { BackfillCheckError, runBackfill } from '../../src/lib/server/prices/backfill.ts';
import { useSeededDb } from './seed';

const seeded = useSeededDb();

// Lightning Bolt printings of the `mini` fixtures and their Cardmarket products
const FDC_163 = { id: '0852f9f3-d7ef-4d31-93e3-93bc7c5a4ec9', product: 910585 };
const SLZ_305 = { id: '0ef3c273-ec92-41d0-9abe-0f99e33db4f5', product: 906377 };

type Prices = Record<string, { normal?: Record<string, number>; foil?: Record<string, number> }>;

async function gz(dir: string, name: string, json: unknown, truncate = 0): Promise<string> {
	const bytes = gzipSync(JSON.stringify(json));
	const path = join(dir, name);
	await writeFile(path, truncate ? bytes.subarray(0, bytes.length - truncate) : bytes);
	return path;
}

/** `AllIdentifiers` and `AllPrices` files: `ids` maps uuid → scryfallId, `prices` uuid → Cardmarket retail. */
async function files(ids: Record<string, string>, prices: Prices, { truncate = 0 } = {}) {
	const dir = await mkdtemp(join(tmpdir(), 'backfill-'));
	const identifiersPath = await gz(dir, 'AllIdentifiers.json.gz', {
		meta: {},
		data: Object.fromEntries(
			Object.entries(ids).map(([uuid, scryfallId]) => [uuid, { identifiers: { scryfallId } }])
		)
	});
	const pricesPath = await gz(
		dir,
		'AllPrices.json.gz',
		{
			meta: {},
			data: Object.fromEntries(
				Object.entries(prices).map(([uuid, retail]) => [
					uuid,
					{ paper: { cardmarket: { retail, currency: 'EUR' } } }
				])
			)
		},
		truncate
	);
	return { identifiersPath, pricesPath };
}

describe('runBackfill', () => {
	beforeEach(async () => {
		const { ctx } = seeded();
		await ctx.sql`TRUNCATE cardmarket_price_history`;
		await ensureMonthPartitions(ctx.sql, '2026-10-01', 'cardmarket_price_history');
	});

	async function ours(
		product: number,
		date: string,
		trend: number,
		trendFoil: number | null = null
	) {
		await seeded().ctx.sql`
			INSERT INTO cardmarket_price_history (id_product, low, trend, avg30, trend_foil, date)
			VALUES (${product}, 150, ${trend}, 190, ${trendFoil}, ${date})`;
	}

	async function rowsOf(product: number) {
		return seeded().ctx.sql`
			SELECT date::text AS date, low, trend, avg30, trend_foil
			FROM cardmarket_price_history WHERE id_product = ${product} ORDER BY date`;
	}

	const bolt = {
		normal: { '2026-08-01': 1.8, '2026-08-02': 1.8, '2026-08-03': 1.9, '2026-10-28': 2 }
	};

	it('writes only the days before our history, in the change-only format', async () => {
		await ours(FDC_163.product, '2026-10-28', 200);
		const paths = await files(
			{ u1: FDC_163.id, u9: 'not-a-printing' },
			{ u1: bolt, u9: bolt, u8: bolt }
		);
		const result = await runBackfill({ sql: seeded().ctx.sql, ...paths, minSample: 1 });
		expect(result).toEqual({
			products: 1,
			rows: 2,
			unmapped: 2,
			conflicts: 0,
			withoutOwn: 0,
			check: { compared: 1, median: 0 },
			foilCheck: { compared: 0, median: null, written: false }
		});
		expect(await rowsOf(FDC_163.product)).toEqual([
			{ date: '2026-08-01', low: null, trend: 180, avg30: null, trend_foil: null },
			{ date: '2026-08-03', low: null, trend: 190, avg30: null, trend_foil: null },
			{ date: '2026-10-28', low: 150, trend: 200, avg30: 190, trend_foil: null }
		]);
	});

	it('a second run writes nothing new', async () => {
		await ours(FDC_163.product, '2026-10-28', 200);
		const paths = await files({ u1: FDC_163.id }, { u1: bolt });
		await runBackfill({ sql: seeded().ctx.sql, ...paths, minSample: 1 });
		const second = await runBackfill({ sql: seeded().ctx.sql, ...paths, minSample: 1 });
		expect(second.rows).toBe(0);
		expect(await rowsOf(FDC_163.product)).toHaveLength(3);
	});

	it('a median difference above 5% stops before any write', async () => {
		await ours(FDC_163.product, '2026-10-28', 200);
		const paths = await files(
			{ u1: FDC_163.id },
			{ u1: { normal: { ...bolt.normal, '2026-10-28': 3 } } }
		);
		await expect(
			runBackfill({ sql: seeded().ctx.sql, ...paths, minSample: 1 })
		).rejects.toBeInstanceOf(BackfillCheckError);
		expect(await rowsOf(FDC_163.product)).toHaveLength(1);
	});

	it('too few comparable products stops before any write', async () => {
		await ours(FDC_163.product, '2026-10-28', 200);
		const paths = await files({ u1: FDC_163.id }, { u1: bolt });
		await expect(runBackfill({ sql: seeded().ctx.sql, ...paths })).rejects.toThrow(/1000/);
		expect(await rowsOf(FDC_163.product)).toHaveLength(1);
	});

	it('our history starting after 2026-10-28 still cuts at 2026-10-28', async () => {
		await ours(FDC_163.product, '2026-11-02', 200);
		const paths = await files(
			{ u1: FDC_163.id },
			{ u1: { normal: { '2026-10-25': 1.5, '2026-10-30': 2, '2026-11-02': 2 } } }
		);
		await runBackfill({ sql: seeded().ctx.sql, ...paths, minSample: 1 });
		expect((await rowsOf(FDC_163.product)).map((r) => r.date)).toEqual([
			'2026-10-25',
			'2026-11-02'
		]);
	});

	it('a second uuid for the same product with a different series is a conflict, the first wins', async () => {
		await ours(FDC_163.product, '2026-10-28', 200);
		const paths = await files(
			{ u1: FDC_163.id, u2: FDC_163.id, u3: FDC_163.id },
			{ u1: bolt, u2: { normal: { '2026-08-01': 5, '2026-10-28': 2 } }, u3: bolt }
		);
		const result = await runBackfill({ sql: seeded().ctx.sql, ...paths, minSample: 1 });
		expect(result.conflicts).toBe(1);
		expect((await rowsOf(FDC_163.product)).map((r) => r.trend)).toEqual([180, 190, 200]);
	});

	it('checkOnly reports the check and writes nothing', async () => {
		await ours(FDC_163.product, '2026-10-28', 200);
		await ours(SLZ_305.product, '2026-10-28', 100);
		const paths = await files(
			{ u1: FDC_163.id, u2: SLZ_305.id },
			{ u1: bolt, u2: { normal: { '2026-08-01': 0.9, '2026-10-28': 1.1 } } }
		);
		const result = await runBackfill({
			sql: seeded().ctx.sql,
			...paths,
			minSample: 1,
			checkOnly: true
		});
		expect(result).toMatchObject({ rows: 0, check: { compared: 2, median: 0.05 } });
		expect(await rowsOf(FDC_163.product)).toHaveLength(1);
		expect(await rowsOf(SLZ_305.product)).toHaveLength(1);
	});

	it('a truncated prices file rejects and writes nothing', async () => {
		await ours(FDC_163.product, '2026-10-28', 200);
		const paths = await files({ u1: FDC_163.id }, { u1: bolt }, { truncate: 10 });
		await expect(runBackfill({ sql: seeded().ctx.sql, ...paths, minSample: 1 })).rejects.toThrow(
			/unexpected end of file/i
		);
		expect(await rowsOf(FDC_163.product)).toHaveLength(1);
	});
	it('products without any history of ours are skipped', async () => {
		await ours(FDC_163.product, '2026-10-28', 200);
		const paths = await files({ u1: FDC_163.id, u2: SLZ_305.id }, { u1: bolt, u2: bolt });
		const result = await runBackfill({ sql: seeded().ctx.sql, ...paths, minSample: 1 });
		expect(result).toMatchObject({ products: 1, withoutOwn: 1 });
		expect(await rowsOf(SLZ_305.product)).toEqual([]);
	});

	it('foil is written once checked against our foil trend', async () => {
		await ours(FDC_163.product, '2026-10-28', 200, 500);
		const paths = await files(
			{ u1: FDC_163.id },
			{ u1: { ...bolt, foil: { '2026-08-01': 4.5, '2026-10-28': 5 } } }
		);
		const result = await runBackfill({ sql: seeded().ctx.sql, ...paths, minSample: 1 });
		expect(result.foilCheck).toEqual({ compared: 1, median: 0, written: true });
		expect((await rowsOf(FDC_163.product)).map((r) => [r.date, r.trend, r.trend_foil])).toEqual([
			['2026-08-01', 180, 450],
			['2026-08-03', 190, 450],
			['2026-10-28', 200, 500]
		]);
	});

	it('a foil difference above 5% stops before any write', async () => {
		await ours(FDC_163.product, '2026-10-28', 200, 500);
		const paths = await files(
			{ u1: FDC_163.id },
			{ u1: { ...bolt, foil: { '2026-08-01': 4.5, '2026-10-28': 9 } } }
		);
		await expect(
			runBackfill({ sql: seeded().ctx.sql, ...paths, minSample: 1 })
		).rejects.toBeInstanceOf(BackfillCheckError);
		expect(await rowsOf(FDC_163.product)).toHaveLength(1);
	});

	it('without enough foil to compare, foil stays empty', async () => {
		await ours(FDC_163.product, '2026-10-28', 200);
		const paths = await files({ u1: FDC_163.id }, { u1: { ...bolt, foil: { '2026-08-01': 4.5 } } });
		const result = await runBackfill({ sql: seeded().ctx.sql, ...paths, minSample: 1 });
		expect(result.foilCheck.written).toBe(false);
		expect((await rowsOf(FDC_163.product)).map((r) => r.trend_foil)).toEqual([null, null, null]);
	});
});
