# Fase 10 parte B — Andamento del prezzo nelle liste: piano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** «▲ 12%» / «▼ 8%» accanto al prezzo nella lista del deck, nella collezione e nei risultati di ricerca, dove
compare anche il prezzo; stesso numero della pagina carta.

**Architecture:** la scelta della tendenza (Cardmarket, altrimenti CardTrader) diventa una funzione pura condivisa
con il grafico. Il job dei prezzi, alla fine, la calcola per ogni stampa e finitura e la scrive in `price_trends`; il
`NOTIFY cards_updated` che già segue ricarica l'indice, che la porta su ogni `IndexedPrinting`. Le liste la leggono
dall'indice, senza query in più, e la mostrano con un componente `TrendBadge`.

**Tech Stack:** SvelteKit, Svelte 5, Drizzle (schema in `tables.ts`, migrazioni con `pnpm db:generate`), postgres.js,
Paraglide, Vitest (unit; int con Docker), Playwright.

**Spec:** `docs/superpowers/specs/2026-11-05-tapped-fase10-macro-aggiornamento-design.md` §4 (parte B).

## Global Constraints

- Calcolo identico alla pagina carta: `trendOf` (fase 7 §4) sul trend Cardmarket della finitura, altrimenti sul minimo CardTrader della stampa; 30 giorni, almeno 7 di storico.
- Il segno compare **solo da ±10%** (`TREND.threshold`); stabile o senza dati: niente.
- Aspetto: «▲ 12%» in salita, «▼ 8%» in discesa. Il verso si legge dalla freccia e dal segno, mai dal solo colore.
- Testo completo come `title` e per i lettori di schermo: «In salita: +12% in 30 giorni (trend Cardmarket)», con i messaggi che esistono già (`history_trend_up`/`down`, `history_trend_detail`, `history_source_cardmarket`/`cardtrader`).
- Il prezzo accanto resta quello di oggi: `cm` dell'indice (minimo Cardmarket credibile, foil se la stampa non ha il normale). Il segno è della stessa stampa e della stessa finitura di quel prezzo.
- Deck: riga senza stampa scelta → il segno della stampa che dà il minimo.
- Risultati: prezzo e segno nelle tre viste; senza prezzo niente, nessun trattino. Griglia: riga piccola sotto l'immagine; testo e divisa: accanto al nome.
- La pagina dei risultati (60 carte) resta entro i limiti di oggi: HTML non più di **+10%** rispetto a prima del cambiamento.

## Review Focus

1. Stampa non inglese senza `cardmarket_id`: prende il prodotto della stessa sigla e numero (come `loadIndex`), quindi lo stesso segno della stampa inglese.
2. Stampa solo foil: `cm` è il prezzo foil, e il segno deve essere quello foil, non quello normale (che non c'è).
3. Giorno in cui una fonte dei prezzi fallisce: le tendenze si calcolano lo stesso con l'ultima data disponibile, e un errore del calcolo non fa fallire il job.
4. Storico corto (meno di 7 giorni) o trend di 30 giorni fa a zero: nessun segno, nessuna divisione per zero.
5. Segno che coincide con la pagina carta per la stessa stampa e finitura, anche quando Cardmarket manca e si usa CardTrader.

---

### Task 1: La tendenza di una stampa, condivisa con il grafico

**Files:**
- Modify: `src/lib/prices/history.ts`, `src/lib/ui/PriceChart.svelte` (il `$derived` `trend`, righe ~78-90)
- Test: `tests/unit/prices/history.test.ts`

**Interfaces:**
- Produces:
  - `export type TrendSource = 'cardmarket' | 'cardtrader'`
  - `export interface PriceTrend extends Trend { source: TrendSource }`
  - `export function priceTrendOf(cardmarket: Step[], cardtrader: Step[], today: string): PriceTrend | null` — `trendOf` su Cardmarket, altrimenti su CardTrader.

- [ ] **Step 1: Write the failing tests**

```ts
describe('priceTrendOf', () => {
	const up = [{ date: '2026-09-01', value: 100 }, { date: '2026-10-20', value: 120 }];
	const down = [{ date: '2026-09-01', value: 100 }, { date: '2026-10-20', value: 80 }];
	it('Cardmarket first', () =>
		expect(priceTrendOf(up, down, '2026-10-30')).toMatchObject({ direction: 'up', source: 'cardmarket' }));
	it('CardTrader when Cardmarket has no trend', () =>
		expect(priceTrendOf([], down, '2026-10-30')).toMatchObject({ direction: 'down', source: 'cardtrader' }));
	it('null when neither has one', () => expect(priceTrendOf([], [], '2026-10-30')).toBeNull());
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm exec vitest run --project unit tests/unit/prices/history.test.ts`
Expected: FAIL, `priceTrendOf is not a function`.

- [ ] **Step 3: Implement `priceTrendOf`, and use it in `PriceChart.svelte`**

The chart keeps its own text for the source (`m.history_source_*` chosen from `trend.source`); its behaviour must not change.

- [ ] **Step 4: Run tests and checks**

Run: `pnpm exec vitest run --project unit tests/unit/prices/history.test.ts && pnpm check`
Expected: PASS; `0 ERRORS 0 WARNINGS`.

- [ ] **Step 5: Commit**

```bash
git add src/lib/prices/history.ts src/lib/ui/PriceChart.svelte tests/unit/prices/history.test.ts
git commit -m "refactor(prices): priceTrendOf condivisa tra grafico e liste"
```

### Task 2: Le tendenze di ogni stampa, ogni notte

**Files:**
- Modify: `src/lib/server/db/tables.ts` (new table), `src/lib/server/prices/run-prices.ts`
- Create: `src/lib/server/prices/trends.ts`, the migration generated by `pnpm db:generate --name price_trends`
- Test: `tests/int/price-trends.test.ts`

**Interfaces:**
- Consumes: `priceTrendOf`, `PriceTrend` (Task 1).
- Produces:
  - table `price_trends`: `printing_id uuid`, `foil boolean`, `change real NOT NULL`, `days smallint NOT NULL`, `source text NOT NULL` (CHECK `cardmarket`/`cardtrader`), `date date NOT NULL`; PK `(printing_id, foil)`; no FK (like the price tables). Drizzle export `priceTrends`.
  - `export async function computeTrends(sql: postgres.Sql): Promise<{ rows: number; date: string | null }>` in `trends.ts`.

Behaviour:
- `date` (the "today" of `trendOf`) = the latest date in `cardmarket_prices_current` and `cardtrader_prices_current`, the greater of the two; both empty → nothing written, `{ rows: 0, date: null }`.
- Cardmarket product of a printing: `coalesce(p.cardmarket_id, <min cardmarket_id of the same set_code and collector_number>)`, the same CTE as `loadIndex` in `src/lib/server/index/build.ts`.
- Steps as `getPriceHistory` (`src/lib/server/pages/price-history.ts`) builds them: Cardmarket `trend || null` and `trend_foil || null` per product; CardTrader `min` per printing and `foil`; `compactSteps`.
- Read the history **one product (or printing) at a time** with a postgres.js cursor ordered by key and date, computing `trendOf` per key and keeping only the result: the history can be tens of millions of rows.
- For every printing and finish (`foil` false/true): `priceTrendOf(cm steps of its product and finish, ct steps of the printing and finish, date)`; write only non-null results.
- One transaction: `DELETE FROM price_trends`, then insert in batches of 1.000.
- In `runPrices`: after the sources, **before** `NOTIFY cards_updated`, only when at least one source succeeded; a failure is logged (`Price trends failed: …`) and does not change the job result, like `compactHistory`.

- [ ] **Step 1: Write the failing tests**

```ts
it('one row per printing and finish with a trend, Cardmarket of the product first', async () => {
	// Counterspell printing P: Cardmarket product 990001 trend 100 on 2026-09-20, 130 on 2026-10-10; current date 2026-10-29
	// CardTrader for P foil: 200 on 2026-10-01, 150 on 2026-10-20 (no Cardmarket foil)
	const out = await computeTrends(ctx.sql);
	expect(out).toEqual({ rows: 2, date: '2026-10-29' });
	expect(await rows()).toEqual([
		{ printing_id: P, foil: false, change: 0.3, days: 30, source: 'cardmarket', date: '2026-10-29' },
		{ printing_id: P, foil: true, change: -0.25, days: 28, source: 'cardtrader', date: '2026-10-29' }
	]);
});
it('a non-English printing without cardmarket_id takes the product of the same set and number', async () => {});
it('the same trend as the card page', async () => {
	// for P: priceTrendOf(getPriceHistory(...).cardmarket.normal, ...cardtrader.normal, history.to) equals the row
});
it('history shorter than 7 days: no row', async () => {});
it('a second run replaces the rows', async () => {});
it('runPrices writes the trends before NOTIFY and survives a failure of computeTrends', async () => {
	// in tests/int/run-prices.test.ts, with the fake sources already used there
});
```

Use `useSeededDb()` and `TRUNCATE` the history, current and `price_trends` tables in `beforeEach`; real values for
`change` are floats: compare with `toBeCloseTo` where needed.

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm exec vitest run --project int tests/int/price-trends.test.ts`
Expected: FAIL, cannot resolve `src/lib/server/prices/trends.ts`.

- [ ] **Step 3: Add the table, generate the migration, implement `computeTrends`, call it from `runPrices`**

Run `pnpm db:generate --name price_trends` after editing `tables.ts`; the new SQL file goes in the commit.

- [ ] **Step 4: Run them to verify they pass**

Run: `pnpm exec vitest run --project int tests/int/price-trends.test.ts tests/int/run-prices.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/server/db/tables.ts src/lib/server/db/migrations src/lib/server/prices/trends.ts src/lib/server/prices/run-prices.ts tests/int/price-trends.test.ts tests/int/run-prices.test.ts
git commit -m "feat(prices): tendenza a 30 giorni di ogni stampa, calcolata ogni notte"
```

### Task 3: Le tendenze nell'indice

**Files:**
- Modify: `src/lib/query/types.ts` (`IndexedPrinting`), `src/lib/server/index/build.ts` (`loadIndex`, `buildIndex`, `PriceMap`)
- Test: `tests/int/index.test.ts`, `tests/unit/index/build.test.ts`

**Interfaces:**
- Consumes: table `price_trends` (Task 2), `PriceTrend` (Task 1).
- Produces on `IndexedPrinting`:
  - `priceTrend: PriceTrend | null` — the trend of the **same finish as `cm`**: foil when `cm` comes from the foil low (no plain low), normal otherwise.
  - `priceTrendFoil: PriceTrend | null` — the trend of the foil finish, for `cmFoil`.

- [ ] **Step 1: Write the failing tests**

```ts
// int: after inserting price_trends rows for a seeded printing
it('loadIndex puts the trends on the printings', async () => {
	expect(printing.priceTrend).toEqual({ direction: 'up', change: 0.3, days: 30, source: 'cardmarket' });
	expect(printing.priceTrendFoil).toBeNull();
});
it('a foil-only printing: priceTrend is the foil trend, like cm', async () => {});
// unit: buildIndex with a price map without trends gives priceTrend and priceTrendFoil null
```

`direction` is not stored: derive it from `change` with `TREND.threshold` exactly as `trendOf` does (extract that
rule into an exported `directionOf(change: number)` in `history.ts` and use it in both).

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm exec vitest run --project int tests/int/index.test.ts && pnpm exec vitest run --project unit tests/unit/index/build.test.ts`
Expected: FAIL on the new tests (`priceTrend` undefined).

- [ ] **Step 3: Implement**

Read `price_trends` in the same `Promise.all` of `loadIndex`; when filling the price map, pick `priceTrend` from the
foil row when the plain credible low is null, as `cm` does.

- [ ] **Step 4: Run them to verify they pass**

Run: same as Step 2. Expected: PASS. Then `pnpm test` (fixtures building `IndexedPrinting` by hand may need the two
new fields): Expected: all unit tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/lib/query/types.ts src/lib/server/index/build.ts src/lib/prices/history.ts tests
git commit -m "feat(index): tendenze dei prezzi sulle stampe"
```

### Task 4: Il segno, componente e testo

**Files:**
- Create: `src/lib/ui/trend-badge.ts`, `src/lib/ui/TrendBadge.svelte`
- Test: `tests/unit/ui/trend-badge.test.ts`

**Interfaces:**
- Consumes: `PriceTrend`, `TREND` (Task 1).
- Produces:
  - `export function trendBadge(trend: PriceTrend | null): { direction: 'up' | 'down'; short: string; change: string } | null` — `null` unless `|change| >= TREND.threshold`; `short` = `'▲ 12%'` / `'▼ 8%'` (rounded percent, no sign); `change` = `'+12%'` / `'−8%'` (the minus of `PriceChart`'s `percent`).
  - `<TrendBadge trend={PriceTrend | null} />`: nothing when `trendBadge` is null; otherwise `<span title={label}>` with the `short` text `aria-hidden` and the `label` in `sr-only`, where `label` = `` `${m.history_trend_up()}: ${m.history_trend_detail({ change, days, source })}` `` (down: `history_trend_down`), `source` from `m.history_source_cardmarket()` / `m.history_source_cardtrader()`. `text-xs tabular-nums`, colour `text-text-2` (the arrow carries the meaning).

- [ ] **Step 1: Write the failing tests**

```ts
it('nothing below 10%', () => expect(trendBadge({ direction: 'flat', change: 0.09, days: 30, source: 'cardmarket' })).toBeNull());
it('up from 10%', () => expect(trendBadge({ direction: 'up', change: 0.1, days: 30, source: 'cardmarket' }))
	.toEqual({ direction: 'up', short: '▲ 10%', change: '+10%' }));
it('nothing above -10%', () => expect(trendBadge({ direction: 'down', change: -0.084, days: 30, source: 'cardtrader' }))
	.toBeNull());
it('down from -10%', () => expect(trendBadge({ direction: 'down', change: -0.125, days: 21, source: 'cardtrader' }))
	.toEqual({ direction: 'down', short: '▼ 13%', change: '−13%' }));
it('null trend', () => expect(trendBadge(null)).toBeNull());
```

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm exec vitest run --project unit tests/unit/ui/trend-badge.test.ts`
Expected: FAIL, cannot resolve `trend-badge.ts`.

- [ ] **Step 3: Implement `trendBadge` and `TrendBadge.svelte`**

- [ ] **Step 4: Run tests and checks**

Run: `pnpm exec vitest run --project unit tests/unit/ui/trend-badge.test.ts && pnpm check`
Expected: PASS; `0 ERRORS 0 WARNINGS`.

- [ ] **Step 5: Commit**

```bash
git add src/lib/ui/trend-badge.ts src/lib/ui/TrendBadge.svelte tests/unit/ui/trend-badge.test.ts
git commit -m "feat(ui): segno dell'andamento del prezzo"
```

### Task 5: Il segno nel deck e nella collezione

**Files:**
- Modify: `src/lib/server/deck/facts.ts` (`DeckCardFacts`, `factsOf`), `src/lib/ui/DeckList.svelte` (riga ~135), `src/lib/server/collection/value.ts` (`itemValue`), `src/lib/server/pages/collection.ts` (`CollectionRowView`), `src/routes/collection/+page.svelte` (vista elenco, riga ~225, e la vista a griglia se mostra il prezzo)
- Test: `tests/unit/deck/facts.test.ts`, `tests/unit/collection/value.test.ts`

**Interfaces:**
- Consumes: `IndexedPrinting.priceTrend` / `priceTrendFoil` (Task 3), `TrendBadge` (Task 4).
- Produces:
  - `DeckCardFacts.priceTrend: PriceTrend | null` — chosen printing's `priceTrend`; without a chosen printing, the `priceTrend` of the paper printing whose `cm` is the minimum (ties: the first in `card.printings` order).
  - `ItemValue.trend: PriceTrend | null` — `priceTrendFoil` for foil/etched rows, `priceTrend` otherwise; `CollectionRowView.trend` carries it.

- [ ] **Step 1: Write the failing tests**

```ts
// facts.test.ts
it('priceTrend of the chosen printing', () => {});
it('without a chosen printing, priceTrend of the cheapest paper printing', () => {});
// value.test.ts
it('trend of the row finish: foil and etched take priceTrendFoil', () => {});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm exec vitest run --project unit tests/unit/deck/facts.test.ts tests/unit/collection/value.test.ts`
Expected: FAIL on the new tests.

- [ ] **Step 3: Implement, and render `<TrendBadge trend={…} />` right after the price in `DeckList` and in the collection rows**

- [ ] **Step 4: Run tests and checks**

Run: `pnpm exec vitest run --project unit tests/unit/deck/facts.test.ts tests/unit/collection/value.test.ts && pnpm check`
Expected: PASS; `0 ERRORS 0 WARNINGS`.

- [ ] **Step 5: Commit**

```bash
git add src/lib/server/deck/facts.ts src/lib/ui/DeckList.svelte src/lib/server/collection/value.ts src/lib/server/pages/collection.ts src/routes/collection/+page.svelte tests/unit/deck/facts.test.ts tests/unit/collection/value.test.ts
git commit -m "feat(deck,collection): segno dell'andamento accanto al prezzo"
```

### Task 6: Prezzo e segno nei risultati di ricerca

**Files:**
- Modify: `src/lib/server/search/search.ts` (`ResultItem`, mapping ~riga 107), `src/lib/ui/ResultsGrid.svelte`, `src/lib/ui/ResultsText.svelte`, `src/lib/ui/ResultsSplit.svelte`
- Test: `tests/int/api.test.ts` (or the int test that already checks the `/api/search` items), `tests/e2e/search.spec.ts`

**Interfaces:**
- Consumes: `IndexedPrinting.priceTrend` (Task 3), `TrendBadge` (Task 4).
- Produces: `ResultItem.trend: PriceTrend | null` (= `p.priceTrend`, the finish of `cm`).

- [ ] **Step 1: Write the failing tests**

```ts
// int: a search item whose printing has a price_trends row carries trend; without it, null
// e2e (search.spec.ts): on the results page, a card with a Cardmarket price shows it in the grid
//   (under the image) and in the text view (next to the name); a card without price shows no price text
```

For the e2e, use a seeded card that has `cardmarket_prices_current` in the e2e seed; if the e2e seed has none, add
one row for one card to the e2e seed and say so in the commit.

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm exec vitest run --project int tests/int/api.test.ts` and `pnpm exec playwright test tests/e2e/search.spec.ts -g "price"`
Expected: FAIL on the new tests.

- [ ] **Step 3: Implement**

Price text = `euro.format(row.cm)` with the same `Intl.NumberFormat` as the other lists, then `<TrendBadge>`. Grid: one
`text-xs` line under the image; text and split views: after the name, before the type, not truncated with it.

- [ ] **Step 4: Run tests, checks and the weight check**

Run: the two commands of Step 2, `pnpm check`, `pnpm lint`. Expected: PASS, no errors.
Weight: with the local build (`pnpm build && node build` on the dev database), the size of the HTML of
`/it/search?q=t:creature` (60 results), measured on this task's BASE commit and on HEAD: Expected: no more than +10%.

- [ ] **Step 5: Commit**

```bash
git add src/lib/server/search/search.ts src/lib/ui/ResultsGrid.svelte src/lib/ui/ResultsText.svelte src/lib/ui/ResultsSplit.svelte tests
git commit -m "feat(search): prezzo e andamento nei risultati"
```

### Task 7: Verifica d'insieme

- [ ] **Step 1: Whole suite**

Run, each to its own log: `pnpm test`, `pnpm test:int`, `pnpm test:e2e`, `pnpm check`, `pnpm lint`.
Expected: all pass, no errors.

- [ ] **Step 2: Look at it**

On the local build with full data (`pnpm db:migrate`, then `pnpm prices` once so `price_trends` is filled): a deck,
the collection and the three result views at 1280 px and 375 px. Expected: the sign sits next to the price, does not
wrap the row on the phone, and the card page of a marked printing shows the same percent.
