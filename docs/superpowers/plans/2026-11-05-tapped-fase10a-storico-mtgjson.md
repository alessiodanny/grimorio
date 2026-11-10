# Fase 10 parte A — Storico prezzi all'indietro da MTGJSON: piano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** un comando, lanciato una volta, che riempie `cardmarket_price_history` con i 90 giorni di trend Cardmarket di
MTGJSON prima del nostro storico, più una nota sotto il grafico della pagina carta.

**Architecture:** funzioni pure in `src/lib/server/prices/mtgjson.ts` (dai dati MTGJSON alle righe di storico, verifica
della misura), lettori in streaming dei due file gzip, un runner che fa due passate sul file dei prezzi (prima verifica,
poi scrittura in una transazione) e un entry point in `worker/` come `prices.ts`. La nota del grafico nasce da una
funzione pura in `src/lib/prices/history.ts`.

**Tech Stack:** Node 24 (TypeScript nativo), `node:zlib` per il gzip, `stream-json` 3 (già una dipendenza), postgres.js,
Vitest (unit; int con testcontainers, serve Docker), Svelte 5.

**Spec:** `docs/superpowers/specs/2026-11-05-tapped-fase10-macro-aggiornamento-design.md` §3 (parte A).

## Global Constraints

- Si scrive **solo** `cardmarket_price_history`, colonne `trend` e `trend_foil`; `low`, `avg30`, `low_foil`, `avg30_foil` NULL.
- Formato a soli cambiamenti: una riga solo quando `(trend, trend_foil)` cambia rispetto alla riga precedente dello stesso prodotto.
- Solo date **prima** di `min(prima data nostra del prodotto, OWN_HISTORY_SINCE)`, con `OWN_HISTORY_SINCE = '2026-10-28'`.
- Rilanciare il comando non duplica niente (`ON CONFLICT DO NOTHING`, chiave `(id_product, date)`).
- Verifica prima di scrivere: almeno **1.000** prodotti confrontabili e differenza relativa mediana **≤ 5%**, altrimenti nessuna scrittura.
- Collegamento: `uuid` MTGJSON → `scryfallId` (`AllIdentifiers`) → `printings.id` → `printings.cardmarket_id`.
- Prezzi MTGJSON in EUR con decimali → centesimi interi con `Math.round(x * 100)`; un valore ≤ 0 conta come assente (per Cardmarket 0 è «nessuna vendita»).
- Nessun dato personale verso MTGJSON: il comando legge solo file locali.
- Testi nuovi in `messages/it.json` e `messages/en.json`: `history_mtgjson` = «Prima del {date}: dati MTGJSON.» / «Before {date}: MTGJSON data.»

## Review Focus

1. Più `uuid` MTGJSON per lo stesso prodotto (carte a due facce, varianti): il risultato deve essere deterministico e i conflitti contati, mai due serie mescolate giorno per giorno.
2. Buchi nella serie MTGJSON (giorni mancanti): il valore resta l'ultimo noto, nessuna riga NULL inventata.
3. Prodotto con il nostro storico che parte **dopo** il 2026-10-28: il taglio resta il 2026-10-28, così la nota del grafico dice il vero.
4. File gzip troncato o JSON rotto a metà: il comando fallisce **prima** di scrivere qualsiasi riga.
5. Prodotto che ha prezzi MTGJSON solo dopo il taglio: nessuna riga, nessun errore.

---

### Task 1: Dai dati MTGJSON alle righe di storico (puro)

**Files:**
- Create: `src/lib/server/prices/mtgjson.ts`
- Test: `tests/unit/prices/mtgjson.test.ts`

**Interfaces:**
- Produces:
  - `export const OWN_HISTORY_SINCE = '2026-10-28'`, defined in `src/lib/prices/history.ts` (shared with the chart, Task 4) and imported by `mtgjson.ts`
  - `export type DailyPrices = Record<string, number>` (data `YYYY-MM-DD` → EUR)
  - `export interface MtgjsonSeries { normal?: DailyPrices; foil?: DailyPrices }`
  - `export interface BackfillRow { date: string; trend: number | null; trendFoil: number | null }`
  - `export function cutoffFor(firstOwn: string | null): string`
  - `export function backfillRows(series: MtgjsonSeries, cutoff: string): BackfillRow[]`
  - `export function relativeDiffs(pairs: Array<{ ours: number; theirs: number }>): number[]`
  - `export function median(values: number[]): number | null`

- [ ] **Step 1: Write the failing tests**

```ts
describe('cutoffFor', () => {
	it('our first date when earlier than OWN_HISTORY_SINCE', () => expect(cutoffFor('2026-10-20')).toBe('2026-10-20'));
	it('never later than OWN_HISTORY_SINCE', () => expect(cutoffFor('2026-11-02')).toBe('2026-10-28'));
	it('OWN_HISTORY_SINCE without our history', () => expect(cutoffFor(null)).toBe('2026-10-28'));
});
describe('backfillRows', () => {
	it('cents, only changes, only before the cutoff, normal and foil merged by date', () => {
		expect(backfillRows({
			normal: { '2026-08-01': 1.2, '2026-08-02': 1.2, '2026-08-03': 1.25, '2026-10-28': 9 },
			foil: { '2026-08-02': 3 }
		}, '2026-10-28')).toEqual([
			{ date: '2026-08-01', trend: 120, trendFoil: null },
			{ date: '2026-08-02', trend: 120, trendFoil: 300 },
			{ date: '2026-08-03', trend: 125, trendFoil: 300 }
		]);
	});
	it('a missing day keeps the last value (no NULL row)', () => {
		expect(backfillRows({ normal: { '2026-08-01': 1, '2026-08-05': 1 } }, '2026-10-28'))
			.toEqual([{ date: '2026-08-01', trend: 100, trendFoil: null }]);
	});
	it('zero or negative counts as no value', () => {
		expect(backfillRows({ normal: { '2026-08-01': 0, '2026-08-02': 2 } }, '2026-10-28'))
			.toEqual([{ date: '2026-08-02', trend: 200, trendFoil: null }]);
	});
	it('nothing before the cutoff, nothing back', () =>
		expect(backfillRows({ normal: { '2026-10-29': 1 } }, '2026-10-28')).toEqual([]));
	it('dates come out sorted whatever the key order', () =>
		expect(backfillRows({ normal: { '2026-08-02': 2, '2026-08-01': 1 } }, '2026-10-28').map((r) => r.date))
			.toEqual(['2026-08-01', '2026-08-02']));
});
describe('relativeDiffs and median', () => {
	it('|theirs - ours| / ours, skipping ours = 0', () =>
		expect(relativeDiffs([{ ours: 100, theirs: 105 }, { ours: 200, theirs: 180 }, { ours: 0, theirs: 5 }]))
			.toEqual([0.05, 0.1]));
	it('median of odd and even lists, null when empty', () => {
		expect(median([3, 1, 2])).toBe(2);
		expect(median([1, 2, 3, 4])).toBe(2.5);
		expect(median([])).toBeNull();
	});
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm exec vitest run --project unit tests/unit/prices/mtgjson.test.ts`
Expected: FAIL, cannot resolve `src/lib/server/prices/mtgjson.ts`.

- [ ] **Step 3: Implement the four functions in `src/lib/server/prices/mtgjson.ts`**

`backfillRows`: union of the dates of `normal` and `foil` below `cutoff`, sorted; walk them carrying the last valid
value of each finish (a day absent from one finish keeps that finish's last value); emit a row only when the pair
differs from the last emitted one; a row whose pair is `(null, null)` is never emitted.

- [ ] **Step 4: Run them to verify they pass**

Run: `pnpm exec vitest run --project unit tests/unit/prices/mtgjson.test.ts`
Expected: PASS, 10 tests.

- [ ] **Step 5: Commit**

```bash
git add src/lib/server/prices/mtgjson.ts src/lib/prices/history.ts tests/unit/prices/mtgjson.test.ts
git commit -m "feat(prices): righe di storico dai prezzi MTGJSON"
```

### Task 2: Lettori in streaming dei file MTGJSON

**Files:**
- Modify: `src/lib/server/prices/mtgjson.ts`
- Test: `tests/unit/prices/mtgjson-read.test.ts`

**Interfaces:**
- Consumes: `MtgjsonSeries` (Task 1).
- Produces:
  - `export async function readScryfallIds(path: string): Promise<Map<string, string>>` — `uuid` → `identifiers.scryfallId`, da `AllIdentifiers.json.gz` (`{ meta, data: { [uuid]: { identifiers: { scryfallId? } } } }`); gli `uuid` senza `scryfallId` restano fuori.
  - `export async function* readCardmarketPrices(path: string): AsyncGenerator<{ uuid: string; series: MtgjsonSeries }>` — da `AllPrices.json.gz` (`data[uuid].paper.cardmarket.retail.{normal,foil}`); salta gli `uuid` senza Cardmarket.

- [ ] **Step 1: Write the failing tests**

Each test writes a small gzip file in a temp directory (`mkdtemp` + `gzipSync`) and reads it back.

```ts
it('readScryfallIds maps uuid to scryfallId and skips the ones without', async () => {
	const path = await gz({ meta: {}, data: {
		u1: { identifiers: { scryfallId: 's1', mcmId: '5' } },
		u2: { identifiers: { mcmId: '6' } }
	} });
	expect(await readScryfallIds(path)).toEqual(new Map([['u1', 's1']]));
});
it('readCardmarketPrices yields the Cardmarket retail series only', async () => {
	const path = await gz({ meta: {}, data: {
		u1: { paper: { cardmarket: { retail: { normal: { '2026-08-01': 1.5 }, foil: { '2026-08-01': 4 } }, currency: 'EUR' },
		                tcgplayer: { retail: { normal: { '2026-08-01': 2 } } } } },
		u2: { paper: { tcgplayer: { retail: { normal: { '2026-08-01': 2 } } } } },
		u3: { mtgo: {} }
	} });
	const out = [];
	for await (const item of readCardmarketPrices(path)) out.push(item);
	expect(out).toEqual([{ uuid: 'u1', series: { normal: { '2026-08-01': 1.5 }, foil: { '2026-08-01': 4 } } }]);
});
it('a truncated gzip file rejects', async () => {
	const path = await gz({ meta: {}, data: { u1: {} } }, { truncate: 10 });
	await expect(async () => { for await (const _ of readCardmarketPrices(path)); }).rejects.toThrow();
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm exec vitest run --project unit tests/unit/prices/mtgjson-read.test.ts`
Expected: FAIL, `readScryfallIds` is not exported.

- [ ] **Step 3: Implement both readers**

Pipeline as in `src/lib/server/import/staging.ts` (`readJsonArray`), but `createReadStream(path)` →
`createGunzip()` → `pick.withParserAsStream({ filter: 'data' })` (`stream-json/filters/pick.js`) →
`streamObject.asStream()` (`stream-json/streamers/stream-object.js`); each item is `{ key: uuid, value }`. Errors of
any stage must reach the async iteration (the truncated-file test).

- [ ] **Step 4: Run them to verify they pass**

Run: `pnpm exec vitest run --project unit tests/unit/prices/mtgjson-read.test.ts`
Expected: PASS, 3 tests.

- [ ] **Step 5: Commit**

```bash
git add src/lib/server/prices/mtgjson.ts tests/unit/prices/mtgjson-read.test.ts
git commit -m "feat(prices): lettura in streaming dei file MTGJSON"
```

### Task 3: Il runner del backfill, con verifica e scrittura

**Files:**
- Create: `src/lib/server/prices/backfill.ts`
- Test: `tests/int/backfill-mtgjson.test.ts`

**Interfaces:**
- Consumes: Task 1 and Task 2 exports; `ensureMonthPartitions(sql, today, table)` from `src/lib/server/import/partitions.ts`; `valueAt`, `compactSteps` from `src/lib/prices/history.ts`.
- Produces:
  - `export class BackfillCheckError extends Error {}`
  - `export interface BackfillOptions { sql: postgres.Sql; pricesPath: string; identifiersPath: string; checkOnly?: boolean; minSample?: number /* default 1000 */; maxMedian?: number /* default 0.05 */; log?: (message: string) => void }`
  - `export interface BackfillResult { products: number; rows: number; unmapped: number; conflicts: number; check: { compared: number; median: number | null } }`
  - `export async function runBackfill(options: BackfillOptions): Promise<BackfillResult>`

Behaviour (decided here, not in the spec):
- **Mapping:** `scryfallId` → `cardmarket_id` from `SELECT id, cardmarket_id FROM printings WHERE cardmarket_id IS NOT NULL`. An `uuid` without mapping counts in `unmapped`.
- **Several `uuid` for one product:** the first one in file order wins; a later one whose `backfillRows` differ counts in `conflicts` and is dropped.
- **Our data:** `firstOwn` = `min(date)` per `id_product` in `cardmarket_price_history`, read **before** any write.
- **Check (pass 1):** for every product, each MTGJSON normal price on a date `>= OWN_HISTORY_SINCE` whose day also has our trend (`valueAt` over our steps from `date >= OWN_HISTORY_SINCE`, value not null) is one pair `{ ours, theirs: Math.round(x * 100) }`. A product contributes at most its first pair, so `compared` counts products. `compared < minSample` or `median > maxMedian` → throw `BackfillCheckError` with both numbers in the message; nothing is written. `checkOnly` returns after the check.
- **Write (pass 2):** read the prices file again; one transaction; `ensureMonthPartitions` for the month of each distinct `YYYY-MM-01` among the rows; insert in batches of 1.000 with `ON CONFLICT (id_product, date) DO NOTHING`; `rows` = inserted count.

- [ ] **Step 1: Write the failing tests**

Use `useSeededDb()` from `tests/int/seed.ts`. The seed already has `printings` with `cardmarket_id` (for example
Lightning Bolt `fdc` 163 → 910585). Each test writes gzip fixtures (`AllIdentifiers`, `AllPrices`) whose `uuid`s map to
seeded printing ids, and inserts our own rows from `2026-10-28`.

```ts
it('writes only the days before our history, in the change-only format', async () => {
	// ours: 910585 trend 200 from 2026-10-28; MTGJSON: 2026-08-01 1.80, 2026-08-02 1.80, 2026-08-03 1.90, 2026-10-28 2.00
	const result = await runBackfill({ sql, pricesPath, identifiersPath, minSample: 1 });
	expect(result).toMatchObject({ products: 1, rows: 2, unmapped: 0, conflicts: 0, check: { compared: 1, median: 0 } });
	expect(await rowsOf(910585)).toEqual([
		{ date: '2026-08-01', low: null, trend: 180, avg30: null, trend_foil: null },
		{ date: '2026-08-03', low: null, trend: 190, avg30: null, trend_foil: null },
		{ date: '2026-10-28', low: 150, trend: 200, avg30: 190, trend_foil: null } // ours, untouched
	]);
});
it('a second run writes nothing new', async () => { /* run twice */ expect(second.rows).toBe(0); });
it('a median difference above 5% stops before any write', async () => {
	// MTGJSON 2026-10-28 = 3.00 against our 200
	await expect(runBackfill({ sql, pricesPath, identifiersPath, minSample: 1 })).rejects.toBeInstanceOf(BackfillCheckError);
	expect(await rowsOf(910585)).toHaveLength(1);
});
it('too few comparable products stops before any write', async () => {
	await expect(runBackfill({ sql, pricesPath, identifiersPath })).rejects.toThrow(/1000/); // default minSample
});
it('our history starting after 2026-10-28 still cuts at 2026-10-28', async () => {
	// ours from 2026-11-02; MTGJSON 2026-10-30 = 2.00 must not be written
});
it('a second uuid for the same product with a different series is a conflict, the first wins', async () => {});
it('checkOnly reports the check and writes nothing', async () => {});
it('a truncated prices file rejects and writes nothing', async () => {});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm exec vitest run --project int tests/int/backfill-mtgjson.test.ts`
Expected: FAIL, cannot resolve `src/lib/server/prices/backfill.ts`.

- [ ] **Step 3: Implement `runBackfill` in `src/lib/server/prices/backfill.ts`**

- [ ] **Step 4: Run them to verify they pass**

Run: `pnpm exec vitest run --project int tests/int/backfill-mtgjson.test.ts`
Expected: PASS, 8 tests.

- [ ] **Step 5: Commit**

```bash
git add src/lib/server/prices/backfill.ts tests/int/backfill-mtgjson.test.ts
git commit -m "feat(prices): backfill dello storico Cardmarket da MTGJSON, con verifica"
```

### Task 4: Nota «dati MTGJSON» sotto il grafico

**Files:**
- Modify: `src/lib/prices/history.ts`, `src/lib/ui/PriceChart.svelte` (vicino a `history_since`, riga ~381), `messages/it.json`, `messages/en.json`
- Test: `tests/unit/prices/history.test.ts`

**Interfaces:**
- Consumes: `OWN_HISTORY_SINCE` from `src/lib/prices/history.ts` (defined in Task 1).
- Produces:
  - `export function importedNote(cardmarket: Step[], from: string | null): string | null` — returns `OWN_HISTORY_SINCE` when the chart starts before it (`from < OWN_HISTORY_SINCE`) and `cardmarket` has a step with a non-null value dated before it; otherwise `null`.

- [ ] **Step 1: Write the failing tests**

```ts
describe('importedNote', () => {
	const steps = [{ date: '2026-08-01', value: 100 }, { date: '2026-10-28', value: 120 }];
	it('the date when the chart shows imported days', () => expect(importedNote(steps, '2026-08-07')).toBe('2026-10-28'));
	it('null when the chart starts on or after it', () => expect(importedNote(steps, '2026-10-28')).toBeNull());
	it('null without Cardmarket values before it', () =>
		expect(importedNote([{ date: '2026-10-28', value: 120 }], '2026-08-07')).toBeNull());
	it('null without a start', () => expect(importedNote(steps, null)).toBeNull());
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm exec vitest run --project unit tests/unit/prices/history.test.ts`
Expected: FAIL, `importedNote` is not exported.

- [ ] **Step 3: Implement `importedNote`, add the messages, render the note**

In `PriceChart.svelte`, with the chart's own `from` and the Cardmarket series of the shown finish, render
`m.history_mtgjson({ date: longFormat.format(dateOf(note)) })` in the same small style as `history_since`, below the
chart. Run `pnpm paraglide` after editing the messages.

- [ ] **Step 4: Run tests and checks**

Run: `pnpm exec vitest run --project unit tests/unit/prices/history.test.ts && pnpm check`
Expected: PASS, and `svelte-check found 0 errors and 0 warnings`.

- [ ] **Step 5: Commit**

```bash
git add src/lib/prices/history.ts src/lib/ui/PriceChart.svelte messages/it.json messages/en.json tests/unit/prices/history.test.ts
git commit -m "feat(card): nota sui dati MTGJSON sotto il grafico dei prezzi"
```

### Task 5: Comando, container e istruzioni

**Files:**
- Create: `worker/backfill-mtgjson.ts`
- Modify: `package.json` (script `backfill:mtgjson`), `deploy/docker-compose.prod.yml` (servizio `worker`), `docs/deploy.md` (§6, nuova sottosezione «Storico prezzi da MTGJSON»)

**Interfaces:**
- Consumes: `runBackfill`, `BackfillCheckError` (Task 3).

- [ ] **Step 1: Write `worker/backfill-mtgjson.ts`**

Same shape as `worker/prices.ts`: reads `DATABASE_URL`; arguments `--prices <file>` and `--identifiers <file>` (both
required) and `--check` (`node:util` `parseArgs`); prints the `BackfillResult` as JSON; exit code 0 on success, 2 on
`BackfillCheckError` (message printed), 1 otherwise. Script: `"backfill:mtgjson": "node --env-file-if-exists=.env worker/backfill-mtgjson.ts"`.

- [ ] **Step 2: Mount the folder in the worker**

In `deploy/docker-compose.prod.yml`, `worker.volumes`: `- ${MTGJSON_DIR:-/opt/tapped/mtgjson}:/data/mtgjson:ro`.

- [ ] **Step 3: Document it in `docs/deploy.md`**

The subsection says, in the style of the file:
- why: MTGJSON keeps 90 days, and the window moves every day;
- how to download and check the two files into `/opt/tapped/mtgjson/` (`AllPrices.json.gz` dated in the name, `AllIdentifiers.json.gz`; `curl -fLO` + `.sha256` + `sha256sum -c`);
- to run `--check` first, then the real run, both via `docker compose exec worker node /app/worker/backfill-mtgjson.ts --prices /data/mtgjson/… --identifiers /data/mtgjson/…`;
- what exit code 2 means: stop, keep the output, go back to the owner.

- [ ] **Step 4: Verify the whole part**

Run, from the repository root, each to its own log file:
- `pnpm test > /tmp/a-unit.log 2>&1; tail -5 /tmp/a-unit.log` — Expected: all unit tests pass.
- `pnpm test:int > /tmp/a-int.log 2>&1; tail -5 /tmp/a-int.log` — Expected: all int tests pass.
- `pnpm check && pnpm lint` — Expected: no errors.
- `docker compose -f deploy/docker-compose.prod.yml config --quiet` with the variables of `deploy/.env.example` — Expected: exit code 0.

- [ ] **Step 5: Commit**

```bash
git add worker/backfill-mtgjson.ts package.json deploy/docker-compose.prod.yml docs/deploy.md
git commit -m "feat(deploy): comando backfill:mtgjson e cartella MTGJSON nel worker"
```
