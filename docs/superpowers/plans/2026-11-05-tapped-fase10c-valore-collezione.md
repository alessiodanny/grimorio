# Fase 10 parte C — Valore della collezione nel tempo: piano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** il valore della collezione passa al trend Cardmarket; in cima alla pagina della collezione un grafico con due
linee («Le tue carte di oggi ai prezzi di allora», «Valore reale»), il riepilogo del periodo e le 5 carte salite e
scese di più in euro.

**Architecture:** l'indice porta il trend Cardmarket di ogni stampa (`trendPrice`, `trendPriceFoil`), e `itemValue`
lo usa: totali, ordinamento, home e righe cambiano insieme. Il job dei prezzi salva ogni notte il valore di ogni
collezione (`collection_value_daily`, la linea 2). La linea 1 si calcola al caricamento della pagina dallo storico
Cardmarket dei prodotti della collezione; la matematica dei periodi è una funzione pura. Il grafico riusa la parte di
`PriceChart` che disegna le serie giornaliere, estratta in `DailyChart`.

**Tech Stack:** SvelteKit, Svelte 5, Drizzle + `pnpm db:generate`, postgres.js, Paraglide, Vitest (unit; int con
Docker), Playwright.

**Spec:** `docs/superpowers/specs/2026-11-05-tapped-fase10-macro-aggiornamento-design.md` §5 (parte C), §2 (vincoli
comuni).

## Global Constraints

- Prezzo della collezione: **trend Cardmarket** della finitura di ogni riga (foil ed etched → foil), condizioni ignorate. Come `cm` oggi: il normale, altrimenti il foil; un trend 0 è «nessuna vendita» → nessun prezzo.
- Il prodotto Cardmarket di una stampa è `coalesce(cardmarket_id, min(cardmarket_id) della stessa sigla e numero)`, come `loadIndex` e `computeTrends`.
- Linea 1: la collezione di oggi (stesse righe e quantità) per i prezzi di ogni giorno. Conta **solo le righe con un prezzo in ogni giorno del periodo**; la pagina dice «Calcolato su {counted} carte di {total}.» (copie).
- Linea 2: il valore salvato ogni notte; parte dal primo giorno salvato, nessuna ricostruzione del passato.
- Periodi: 30, 90 (di partenza), 365 giorni; un periodo più lungo dello storico parte dal primo giorno di storico, come il grafico della pagina carta.
- Riepilogo: valore di oggi e variazione della **linea 1** nel periodo, «▲ 4% in 30 giorni» (freccia e segno, mai solo colore; qui anche sotto il 10%).
- Chi si è mosso di più: le 5 righe salite e le 5 scese di più **in euro** (`quantità × (ultimo − primo)`), solo tra le righe contate; nessuna variazione → in nessuna delle due liste.
- Grafico: stile e colori della fase 7 (`--series-1`, `--series-2`), legenda, tabella dei dati dietro «Mostra i dati», disegnato dal server in SVG.
- Visibile solo al proprietario (la pagina della collezione lo è già). Collezione vuota: né grafico né riepilogo.
- Il caricamento della pagina della collezione resta veloce: con 5.000 righe il calcolo della linea 1 aggiunge al massimo **150 ms** (misurati sul database locale).
- Testi in `messages/it.json` e `messages/en.json`.

## Review Focus

1. Stampe uscite durante il periodo, o prodotti senza storico: fuori dal conteggio, mai contate 0, e il numero «calcolato su» lo dice.
2. Una riga foil di una stampa che ha solo il prezzo normale: niente prezzo (non il normale), come oggi `cmFoil`.
3. La collezione svuotata: la notte dopo la linea 2 scrive 0, non smette di scrivere.
4. Il giorno in cui Cardmarket fallisce: nessun valore salvato con la data di oggi e i prezzi di ieri.
5. Periodo di 365 giorni con 3 mesi di storico: parte dal primo giorno di storico, non conta tutto come mancante.

---

### Task 1: Il trend Cardmarket nell'indice

**Files:** `src/lib/query/types.ts`, `src/lib/server/index/build.ts`; tests `tests/int/index.test.ts`, `tests/unit/index/build.test.ts`, `tests/unit/query/fixtures.ts` (new fields).

**Interfaces — Produces** on `IndexedPrinting`: `trendPrice: number | null` (EUR, Cardmarket trend: plain, else foil; 0 → null), `trendPriceFoil: number | null` (foil trend; 0 → null). `Price` gets the two optional fields.

- [ ] **Step 1: failing tests** — int: after `cardmarket_prices_current` rows (trend 150/trend_foil 400; trend 0/trend_foil 300; trend NULL/trend_foil NULL), `loadIndex` gives `trendPrice` 1.5/`trendPriceFoil` 4, 3/3 (zero plain → foil), null/null. Unit: `buildIndex` without them → both null.
- [ ] **Step 2: run, expect FAIL** — `pnpm exec vitest run --project int tests/int/index.test.ts` and `pnpm exec vitest run --project unit tests/unit/index/build.test.ts`.
- [ ] **Step 3: implement** — `cmRows` already reads `trend`/`trendFoil`.
- [ ] **Step 4: run, expect PASS**; `pnpm test` all green.
- [ ] **Step 5: commit** `feat(index): trend Cardmarket delle stampe`.

### Task 2: Il valore della collezione al trend

**Files:** `src/lib/server/collection/value.ts` (`itemValue`), `messages/it.json`, `messages/en.json`, `src/routes/collection/+page.svelte` (nota sotto i totali), `src/lib/server/pages/collection.ts`; tests `tests/unit/collection/value.test.ts`, `tests/int/collection-pages.test.ts` if it pins values.

**Interfaces — Produces:** `ItemValue.cm` = `trendPrice` (nonfoil) / `trendPriceFoil` (foil, etched). `ct` unchanged. `CollectionPage.valueNotice: boolean` — true until `VALUE_NOTICE_UNTIL = '2027-01-31'` (exported constant in `pages/collection.ts`, compared with today's UTC date).

- [ ] **Step 1: failing tests** — value.test: with prices `cm: 1, trendPrice: 1.2, cmFoil: 4, trendPriceFoil: 4.5`: nonfoil `cm` 1.2, foil and etched 4.5; a foil row of a printing with only `trendPrice` → `cm` null; `collectionTotals` sums the trend. Update the existing expectations that pinned the low.
- [ ] **Step 2: run, expect FAIL** — `pnpm exec vitest run --project unit tests/unit/collection/value.test.ts`.
- [ ] **Step 3: implement** — messages:
  - `collection_value_note` → it «Trend Cardmarket della finitura di ogni carta; le condizioni non cambiano il prezzo (le guide di Cardmarket e CardTrader non le distinguono).» / en «Cardmarket trend of each card's finish; conditions do not change the price (the Cardmarket and CardTrader guides do not tell them apart).»
  - new `collection_value_changed` → it «Da novembre 2026 il valore Cardmarket usa il trend invece del prezzo minimo: per questo il totale è cambiato.» / en «Since November 2026 the Cardmarket value uses the trend instead of the lowest price: that is why the total changed.» Shown under the note while `valueNotice`.
- [ ] **Step 4: run, expect PASS**; `pnpm test`, `pnpm exec vitest run --project int tests/int/collection-pages.test.ts tests/int/home.test.ts`, `pnpm check`.
- [ ] **Step 5: commit** `feat(collection): valore al trend Cardmarket`.

### Task 3: Il valore di ogni collezione, ogni notte

**Files:** `src/lib/server/db/tables.ts` + migration (`pnpm db:generate --name collection_value_daily`), create `src/lib/server/collection/value-daily.ts`, modify `src/lib/server/prices/run-prices.ts`; tests `tests/int/value-daily.test.ts`, `tests/int/run-prices.test.ts`.

**Interfaces — Produces:**
- table `collection_value_daily`: `user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE`, `date date NOT NULL`, `value_cents bigint NOT NULL`, `copies integer NOT NULL`, `missing integer NOT NULL` (copies without price); PK `(user_id, date)`. Drizzle export `collectionValueDaily`.
- `export async function snapshotCollectionValues(sql: postgres.Sql, today: string): Promise<{ users: number; date: string | null }>`.

Behaviour: `date` = `max(date)` of `cardmarket_prices_current`; if that is not the job's `today` (Cardmarket failed today) or the table is empty → write nothing, `{ users: 0, date: null }`. Value per user in SQL, the same rule as `itemValue`: product as in Global Constraints, `nonfoil` → `coalesce(nullif(trend, 0), nullif(trend_foil, 0))`, foil/etched → `nullif(trend_foil, 0)`; × quantity, summed; copies and missing copies counted. Users with items, **plus** users with an earlier row (they get `0, 0, 0`). Upsert on `(user_id, date)`. In `runPrices`: after the trends, only when Cardmarket succeeded today; failure logged (`Collection values failed: …`), the job result unchanged; injectable as `deps.collectionValues` like `deps.trends`.

- [ ] **Step 1: failing tests** — the value equals `collectionTotals(loadIndex(...), items).cm` in cents for a seeded collection with nonfoil, foil, a non-English printing without `cardmarket_id`, and a card without price (counted in `missing`); an emptied collection gets 0 the next run; Cardmarket current date ≠ today → nothing; second run same day → one row (upsert); runPrices calls it after the trends and survives its failure.
- [ ] **Step 2: run, expect FAIL** — `pnpm exec vitest run --project int tests/int/value-daily.test.ts`.
- [ ] **Step 3: implement**.
- [ ] **Step 4: run, expect PASS** — plus `tests/int/run-prices.test.ts`; `pnpm lint` (prettier on the generated meta JSON).
- [ ] **Step 5: commit** `feat(collection): valore di ogni collezione salvato ogni notte`.

### Task 4: I periodi della linea 1 (puro)

**Files:** create `src/lib/collection/value-history.ts`; test `tests/unit/collection/value-history.test.ts`.

**Interfaces — Produces:**
```ts
export const VALUE_RANGES = [30, 90, 365] as const;
export type ValueRange = (typeof VALUE_RANGES)[number];
export interface ItemSeries { key: string; name: string; set: string; cn: string; finish: Finish; quantity: number;
	/** cents per day of `days`, null without a price that day */ daily: Array<number | null> }
export interface Mover { key: string; name: string; set: string; cn: string; finish: Finish; delta: number /* cents */ }
export interface PeriodView { from: string; to: string; days: string[]; market: number[] /* cents per day */;
	counted: number; total: number /* copies */; change: number | null; up: Mover[]; down: Mover[] }
export function valuePeriods(items: ItemSeries[], days: string[], firstHistoryDay: string): Record<ValueRange, PeriodView>
```
`days` are the last 365 days up to `to`; period `r` uses the last `r` days, starting no earlier than `firstHistoryDay`.
`change` = (last − first) / first of `market`, null when first is 0 or nothing is counted.

- [ ] **Step 1: failing tests** — two items fully priced and one priced only from the middle: the third is out of `market` and of `counted`; `market` per day exact; `change`; up/down sorted by `delta` in euros (a 0,20 € card doubling ranks below a 50 € card losing 15%); at most 5 each; zero delta in neither; period clipped by `firstHistoryDay`; empty items → `counted` 0, `change` null.
- [ ] **Step 2: run, expect FAIL** — `pnpm exec vitest run --project unit tests/unit/collection/value-history.test.ts`.
- [ ] **Step 3: implement**. **Step 4: PASS.** **Step 5: commit** `feat(collection): periodi del valore nel tempo`.

### Task 5: Dal database alla vista del valore

**Files:** create `src/lib/server/pages/collection-value.ts`; modify `src/routes/collection/+page.server.ts`; test `tests/int/collection-value.test.ts`.

**Interfaces — Consumes:** `valuePeriods` (Task 4), `collectionValueDaily` (Task 3), `IndexedPrinting` names. **Produces:**
```ts
export interface CollectionValueView { today: number /* cents, = totals.cm × 100 */;
	periods: Record<ValueRange, PeriodView & { real: Array<number | null> /* cents per day of `days` */ }> }
export async function collectionValue(db: Db, sql: postgres.Sql, index: SearchIndex, items: CollectionItemRow[]): Promise<CollectionValueView | null>
```
Null for an empty collection or without Cardmarket current prices. `to` = latest `cardmarket_prices_current` date;
`firstHistoryDay` = earliest date in `cardmarket_price_history`. Queries:
- the products of the items' printings (the CTE of Global Constraints, restricted to their ids);
- the history rows of those products with `date > to − 365`, **plus** the last row on or before that day per product (`DISTINCT ON`), ordered by the table columns (`h.id_product, h.date` — not the `date::text` alias, see part B);
- the user's `collection_value_daily` rows in the window.
Daily price of an item: nonfoil → trend, else trend_foil of that day (plain else foil for nonfoil, as Task 1); a zero
trend is no price. The page loader adds `value` to its data (not computed while the index is loading).

- [ ] **Step 1: failing tests** — seeded collection plus history rows: `market` of period 30 equals the hand sum; the real line from `collection_value_daily`; an item whose product has no history is outside `counted`; empty collection → null.
- [ ] **Step 2: FAIL** — `pnpm exec vitest run --project int tests/int/collection-value.test.ts`. **Step 3: implement.** **Step 4: PASS.**
- [ ] **Step 5: timing** — on the local database (`pnpm db:migrate`, `pnpm prices` for real prices), a script in the plan workspace inserts a 5.000-row collection for a test user and history rows for 90 days, then times `collectionValue` (median of 5 runs). Expected ≤ 150 ms. Remove the test data afterwards.
- [ ] **Step 6: commit** `feat(collection): valore nel tempo dal database alla pagina`.

### Task 6: `DailyChart`, estratto da `PriceChart`

**Files:** create `src/lib/ui/DailyChart.svelte`; modify `src/lib/ui/PriceChart.svelte`; guard: `tests/e2e/search.spec.ts` (the card page chart test).

**Interfaces — Produces:** `<DailyChart days={string[]} series={Array<{ key: string; label: string; color: string; values: Array<number | null> }>} label={string /* aria label of the chart */} {locale} tableDays={string[]} />` — the SVG (axes, grid, lines, end labels, crosshair with pointer and arrow keys, tooltip and its screen-reader twin), the legend and «Mostra i dati» with the rows of `tableDays`. `PriceChart` keeps its controls (period, finish), the trend sentence and the notes, and passes `days`, the sampled values and `changes` as `tableDays`.

- [ ] **Step 1: run the guard before** — `pnpm exec playwright test tests/e2e/search.spec.ts -g "andamento del prezzo"`: PASS.
- [ ] **Step 2: extract**; no visible change on the card page.
- [ ] **Step 3: run the guard again** — PASS; `pnpm check`, `pnpm lint`.
- [ ] **Step 4: commit** `refactor(ui): DailyChart estratto da PriceChart`.

### Task 7: Il grafico e il riepilogo nella collezione

**Files:** create `src/lib/ui/CollectionValue.svelte`; modify `src/routes/collection/+page.svelte`, `messages/*.json`, `tests/e2e/global-setup.ts` (history for the e2e), `tests/e2e/collection.spec.ts`.

New messages (it / en):
- `collection_value_heading` «Valore nel tempo» / «Value over time»
- `collection_value_today` «Valore di oggi: {value}» / «Value today: {value}»
- `collection_value_change` «{change} in {days} giorni» / «{change} in {days} days» (with ▲/▼ before, `percentOf`; «→ 0%» when 0)
- `collection_value_market` «Le tue carte di oggi ai prezzi di allora» / «Your cards of today at the prices of then»
- `collection_value_real` «Valore reale» / «Actual value»
- `collection_value_real_since` «Il valore reale si salva ogni notte dal {date}.» / «The actual value is saved every night since {date}.»
- `collection_value_coverage` «Calcolato su {counted} carte di {total}.» / «Worked out on {counted} cards out of {total}.»
- `collection_value_up` «Salite di più» / «Up the most»; `collection_value_down` «Scese di più» / «Down the most»
- `collection_value_chart` «Valore della collezione dal {from} al {to}» / «Collection value from {from} to {to}»

Layout: a `section` with heading, period buttons (like `PriceChart`), «Valore di oggi» and the change of the chosen
period, `DailyChart` with the two lines (`--series-1` market, `--series-2` real), the coverage line, the two lists
side by side from `sm:` (name linking to the card page, set and number, finish when not normal, delta in euros with
sign). Above the rows of the collection, below the totals.

- [ ] **Step 1: failing e2e** — `global-setup.ts` adds Cardmarket history 40 and 20 days back for a few products of the e2e collection (different trends), so the chart has a month; in `collection.spec.ts`, after the import: the region «Valore nel tempo» shows «Valore di oggi», the legend with both lines, «Calcolato su», at least one card under «Salite di più» or «Scese di più», and the period buttons change the change text.
- [ ] **Step 2: FAIL** — `pnpm exec playwright test tests/e2e/collection.spec.ts`. **Step 3: implement.** **Step 4: PASS**, then `pnpm test:e2e` all.
- [ ] **Step 5: commit** `feat(collection): grafico del valore nel tempo e carte che si sono mosse di più`.

### Task 8: Verifica d'insieme

- [ ] `pnpm test`, `pnpm test:int`, `pnpm test:e2e`, `pnpm check`, `pnpm lint`: all pass.
- [ ] Visual check of the card page chart (unchanged) and of the collection at 1280 and 375 px. The collection needs a signed-in user: on the local build use the e2e fake sign-in if available, otherwise the e2e screenshots (`page.screenshot` in a throwaway run) — say which.
