# Tapped fase 2 — Piano di implementazione

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** per ogni stampa, i prezzi di oggi da Cardmarket (price guide) e CardTrader (minimo per lingua e foil), visibili
nella pagina carta e nell'anteprima, cercabili con `cm:`/`ct:` e conservati come storico per la fase 4.

**Architecture:** un nuovo job notturno (`worker/prices.ts`, 05:00 UTC) legge le due fonti in modo indipendente. Per
ciascuna riscrive una tabella piccola di prezzi correnti e aggiunge allo storico partizionato solo i valori cambiati, poi
manda `NOTIFY cards_updated`. L'indice in memoria legge le tabelle correnti e aggiunge `cm` e `ct` a ogni stampa; la
libreria di query ottiene due operatori numerici e due ordinamenti. La pagina carta legge i dettagli dal database.

**Tech Stack:** quello della fase 1 (Node 24, SvelteKit, Drizzle + postgres.js, Vitest, testcontainers, Playwright).
Nessuna dipendenza nuova.

**Spec:** `docs/superpowers/specs/2026-10-27-tapped-fase2-prezzi-design.md`. Chi esegue legge sia questo piano sia la
specifica. Dove la specifica fissa un valore, vale la specifica.

## Global Constraints

- Prezzi in **centesimi di euro** (`integer`) nel database; in euro (`number`) solo nell'indice e nelle API, come `eur`.
- `src/lib/query/**` resta TypeScript puro: niente import da `src/lib/server/**`, da Node o da npm (tranne `re2js`).
- CardTrader: al massimo **8 richieste al secondo** in totale, backoff esponenziale sui `429` e sui `5xx` (3 tentativi),
  header `Authorization: Bearer <CARDTRADER_TOKEN>`. Il token non finisce mai nei log né negli errori salvati.
- Cardmarket: un solo download al giorno per file, nessuna richiesta alle pagine del sito.
- Le due fonti sono indipendenti: un errore in una non annulla l'altra.
- Controllo di sanità: una fonte fallisce se le righe con prezzo sono meno del **70%** di quelle del giorno prima (saltato
  al primo giro).
- Storico: solo i cambiamenti; oltre 12 mesi l'ultima riga per chiave e settimana ISO.
- Testi dell'interfaccia solo da Paraglide, in italiano e inglese.
- I test non usano la rete: fixture salvate in `tests/fixtures/prices/`.

## Review Focus

1. **Lingue CardTrader ↔ Scryfall:** un prezzo per la lingua `xx` finisce solo sulla stampa con stesso set, numero e
   lingua `xx`; mai su un'altra lingua. Test nei Task 4 e 8.
2. **Condizioni:** `min` considera solo NM o migliore, non firmate, non alterate, non graduate; se nessuna delle 25
   offerte lo è, `min` è vuoto e non il prezzo di una copia rovinata. Test nel Task 4.
3. **Storico a cambiamenti:** stesso prezzo due giorni di fila → nessuna riga nuova; prezzo sparito → una riga vuota;
   rieseguire il job nello stesso giorno non duplica nulla. Test nel Task 5.
4. **Fonte rotta:** valuta diversa da EUR, token mancante o sbagliato, file Cardmarket illeggibile → quella fonte
   `failed`, l'altra salvata, prezzi del giorno prima intatti. Test nel Task 6.
5. **Pagine senza prezzi:** stampa senza `cardmarket_id`, senza blueprint o con database appena creato → "Nessuna
   offerta", mai `0,00 €` né un errore. Test nei Task 10 e 12.

---

## Mappa dei file

```
src/lib/server/db/
  prices.ts                          tipi Drizzle delle tabelle prezzi (solo tipizzazione, come price-snapshots.ts)
  migrations/0004_prices.sql         tabelle correnti, storico partizionato, blueprint, import_runs.kind
src/lib/server/import/partitions.ts  ensureMonthPartitions per qualunque tabella partizionata
src/lib/server/prices/
  cardmarket.ts                      download e lettura della price guide
  cardtrader-client.ts               client API v2 con limiti e retry
  cardtrader.ts                      aggregazione offerte → minimi, mappa blueprint → stampe, lingue
  store.ts                           scrittura correnti + storico a cambiamenti, sanità
  retention.ts                       compattazione dello storico oltre 12 mesi
  run-prices.ts                      orchestrazione del job
  links.ts                           link ai negozi con affiliazione
worker/prices.ts                     entry del job
src/lib/query/types.ts, operators/printing.ts, compile.ts     cm, ct, order:cm, order:ct
src/lib/server/index/build.ts, search/search.ts               campi e ordinamenti nell'indice
src/lib/server/pages/card.ts, preview.ts, api/handlers.ts     prezzi nelle pagine e nelle API
src/lib/ui/PriceTable.svelte, CardPreview.svelte, card-page.ts, syntax.ts, filters.ts, Footer.svelte
src/routes/card/[set]/[number]/[[lang]]/+page.svelte
tests/fixtures/prices/               estratto price guide, risposte CardTrader registrate
tests/fixtures/fake-prices.ts        fonti finte per test, seed ed e2e
deploy/crontab, deploy/docker-compose.prod.yml, deploy/.env.example, docs/deploy.md, README.md
```

---

## Milestone A — Database

### Task 1: Tabelle dei prezzi

**Files:**
- Create: `src/lib/server/db/migrations/0004_prices.sql` (scritta a mano, come `0001_partitions.sql`),
  `src/lib/server/db/prices.ts`
- Modify: `src/lib/server/db/tables.ts` (`importRuns.kind`), `src/lib/server/import/partitions.ts`,
  `src/lib/server/import/run-import.ts` (scrive `kind: 'scryfall'`)
- Test: `tests/int/prices-schema.test.ts`, `tests/int/import.test.ts`

**Interfaces:**
- Produces:

```ts
export type PriceSource = 'cardmarket' | 'cardtrader';
export type RunKind = 'scryfall' | PriceSource;
// partitions.ts: la tabella diventa un parametro; il default resta price_snapshots
export function ensureMonthPartitions(sql: postgres.Sql, today: string, table?: PartitionedTable): Promise<void>;
export type PartitionedTable = 'price_snapshots' | 'cardmarket_price_history' | 'cardtrader_price_history';
```

- Tabelle esattamente come la specifica §5.1 e §5.2; storico con PK `(chiave, date)`, `PARTITION BY RANGE (date)`, senza
  foreign key verso `printings`.
- `import_runs.kind text not null default 'scryfall'`; le righe esistenti restano `scryfall`.

- [x] **Step 1:** test d'integrazione che falliscono: dopo `migrate` le tabelle esistono con le colonne e le PK della
  specifica; `ensureMonthPartitions(sql, '2026-12-15', 'cardtrader_price_history')` crea dicembre e gennaio; un import
  Scryfall scrive `kind = 'scryfall'`.
- [x] **Step 2:** `pnpm test:int prices-schema import`. Atteso: FAIL.
- [x] **Step 3:** scrivi la migrazione e il journal di drizzle-kit (vedi come è registrata `0001_partitions.sql`), i tipi
  in `prices.ts` e la colonna in `tables.ts`. In `partitions.ts` il nome della partizione diventa
  `<tabella>_y2026m12`; il nome viene solo dalla lista chiusa `PartitionedTable`, mai da input.
- [x] **Step 4:** `pnpm test:int`. Atteso: PASS (anche i test della fase 1).
- [x] **Step 5:** commit `feat(db): tabelle dei prezzi Cardmarket e CardTrader, import_runs.kind`.

> **Fatto, con due differenze.** Le tabelle correnti e i blueprint sono in `tables.ts` e la loro migrazione
> (`0004_prices.sql`) è generata da drizzle-kit; solo lo storico partizionato è scritto a mano (`0005_price_history.sql`,
> tipi in `prices.ts`). Inoltre `runImport` decide lo `skipped` guardando solo le righe `kind = 'scryfall'`: senza, un
> giro riuscito del job dei prezzi gli avrebbe fatto rifare l'import.

---

## Milestone B — Fonti

### Task 2: Price guide Cardmarket

**Files:**
- Create: `src/lib/server/prices/cardmarket.ts`, `tests/fixtures/prices/price_guide_extract.json`
- Test: `tests/unit/prices/cardmarket.test.ts`

**Interfaces:**
- Produces:

```ts
export interface CardmarketPrice {
	idProduct: number;
	low: number | null; trend: number | null; avg30: number | null;          // centesimi
	lowFoil: number | null; trendFoil: number | null; avg30Foil: number | null;
}
export const PRICE_GUIDE_URL = 'https://downloads.s3.cardmarket.com/productCatalog/priceGuide/price_guide_1.json';
export interface PriceGuide { createdAt: string; prices: CardmarketPrice[]; duplicates: number }
export function toCents(euro: number | null | undefined): number | null;
export function parsePriceGuide(json: unknown): PriceGuide;
export function fetchPriceGuide(opts?: { fetchImpl?: typeof fetch; retryBaseMs?: number }): Promise<PriceGuide>;
```

- [x] **Step 1:** salva in `tests/fixtures/prices/price_guide_extract.json` le prime 30 voci del file reale più `version`
  e `createdAt` (una volta, a mano; il file è pubblico). Aggiungi a mano 3 voci limite: tutti i valori `null`, valori con
  più di due decimali, `idProduct` ripetuto.
- [x] **Step 2:** test che falliscono:
  - conversione in centesimi con arrotondamento (`0.075` → `8`);
  - voci tutte vuote scartate;
  - `idProduct` ripetuto: vince l'ultima voce, e il conteggio dei doppi è esposto;
  - forma sbagliata (`priceGuides` mancante, `idProduct` non numerico) → errore con messaggio chiaro;
  - `fetchPriceGuide` con `fetchImpl` finto: 3 tentativi sui `5xx`, poi errore.
- [x] **Step 3:** `pnpm test cardmarket`. Atteso: FAIL. Implementa. Atteso: PASS.
- [x] **Step 4:** commit `feat(prices): lettura della price guide Cardmarket`.

> **Fatto.** File reale del 2026-10-27: 128.915 voci, 126.299 con almeno un prezzo, nessun doppio, letto in circa
> 0,5 s con 65 MB di heap. Contiene anche categorie diverse dalle carte singole: si salvano tutte, il join con
> `printings.cardmarket_id` tiene solo quelle che servono.

### Task 3: Client CardTrader

**Files:**
- Create: `src/lib/server/prices/cardtrader-client.ts`
- Test: `tests/unit/prices/cardtrader-client.test.ts`

**Interfaces:**
- Produces:

```ts
export interface CardTraderClient {
	info(): Promise<{ id: number; name: string }>;
	magicGameId(): Promise<number>;
	expansions(gameId: number): Promise<{ id: number; code: string; name: string }[]>;
	blueprints(expansionId: number): Promise<CtBlueprint[]>;
	products(expansionId: number, opts: { language: string; foil: boolean }): Promise<Map<number, CtProduct[]>>;
}
export interface CtBlueprint { id: number; expansionId: number; name: string; version: string | null; scryfallId: string | null; cardMarketIds: number[] }
export interface CtProduct {
	blueprintId: number; priceCents: number; currency: string; quantity: number; graded: boolean;
	condition: string | null; language: string | null; foil: boolean; signed: boolean; altered: boolean; zero: boolean; onVacation: boolean;
}
export function createCardTraderClient(opts: { token: string; fetchImpl?: typeof fetch; minIntervalMs?: number /* 125 */; retryBaseMs?: number }): CardTraderClient;
```

- La valuta si controlla sui prodotti (`price.currency`, documentato), non su `/info`: la documentazione non dice in
  quale campo di `/info` stia. Il Task 6 fa fallire la fonte se un prodotto non è in `EUR`.
- I prodotti con `on_vacation` restano nel risultato con `onVacation: true`; li scarta l'aggregazione (Task 4).

- [x] **Step 1:** test con `fetchImpl` finto che falliscono:
  - header `Authorization: Bearer x` su ogni richiesta; il token non compare nel messaggio d'errore;
  - due richieste consecutive distano almeno `minIntervalMs`;
  - `429` e `503` ritentati con backoff, `401` no;
  - `expansions` filtra per `game_id`;
  - `products` mappa `properties_hash` (`condition`, `mtg_language`, `mtg_foil`, `signed`, `altered`) e
    `user.can_sell_via_hub` → `zero`.
- [x] **Step 2:** `pnpm test cardtrader-client`. Atteso: FAIL. Implementa sul modello di `scryfall/client.ts`
  (catena di partenze per il throttling). Atteso: PASS.
- [x] **Step 3:** commit `feat(prices): client dell'API CardTrader`.

> **Fatto.** Le liste si accettano sia nude sia come `{ array: [...] }` (forma dell'esempio di `/games` nella
> documentazione): quale delle due usi davvero ogni endpoint si verifica nel Task 13.

### Task 4: Minimi CardTrader e collegamento alle stampe

**Files:**
- Create: `src/lib/server/prices/cardtrader.ts`
- Test: `tests/unit/prices/cardtrader.test.ts`

**Interfaces:**
- Consumes: `CtBlueprint`, `CtProduct`
- Produces:

```ts
export interface CtMinimum { blueprintId: number; lang: string /* codice Scryfall */; foil: boolean; min: number | null; minZero: number | null; count: number }
// `filter.language` è il codice CardTrader (quello dei prodotti)
export function minimaOf(products: CtProduct[], filter: { language: string; foil: boolean }): Pick<CtMinimum, 'min' | 'minZero' | 'count'>;
export const setCnLangKey: (set: string, cn: string, lang: string) => string;
export function toScryfallLang(ctLanguage: string): string | null;   // tabella chiusa, null se sconosciuta
export function toCardTraderLang(scryfallLang: string): string | null;
export interface PrintingKey { id: string; set: string; cn: string; lang: string }
export function mapToPrintings(
	minima: CtMinimum[],
	blueprints: Map<number, CtBlueprint>,
	printingsById: Map<string, PrintingKey>,                    // per risolvere scryfall_id → set + numero
	printingBySetCnLang: Map<string, string>                    // `${set}|${cn}|${lang}` → printing id
): { rows: (CtMinimum & { printingId: string })[]; skipped: { noScryfallId: number; unknownScryfallId: number; noPrintingInLang: number } };
```

- Condizioni ammesse per `min`: `Near Mint` e `Mint` (verifica i valori esatti sulle risposte registrate nel Task 13 e
  aggiorna la costante e il test).

- [x] **Step 1:** test che falliscono:
  - `minimaOf` ignora firmate, alterate, graduate, in vacanza, condizione peggiore di NM, lingua o foil diversi;
  - `min` vuoto se nessuna offerta è ammessa; `count` conta solo le ammesse; `minZero` solo tra quelle con `zero`;
  - `toScryfallLang`/`toCardTraderLang` sono l'una l'inverso dell'altra sui codici noti (`en`, `it`, `de`, `fr`, `es`,
    `pt`, `ja`, `ko`, `ru`, `zhs`, `zht`), `null` per gli altri;
  - `mapToPrintings` mette il prezzo `it` sulla stampa italiana con stesso set e numero, conta i tre tipi di scarto, non
    mette mai un prezzo su una lingua diversa.
- [x] **Step 2:** `pnpm test cardtrader`. Atteso: FAIL. Implementa. Atteso: PASS.
- [x] **Step 3:** commit `feat(prices): minimi CardTrader per lingua e foil`.

> **Fatto.** `minimaOf` scarta anche le offerte esaurite (`quantity` 0) e quelle non in euro. I codici CardTrader di
> giapponese, coreano e cinese (`jp`, `kr`, `zh-CN`, `zh-TW`) sono ipotesi da verificare nel Task 13.

---

## Milestone C — Job

### Task 5: Scrittura dei prezzi e storico a cambiamenti

**Files:**
- Create: `src/lib/server/prices/store.ts`
- Test: `tests/int/prices-store.test.ts`

**Interfaces:**
- Produces:

```ts
export interface StoreResult { rows: number; historyRows: number; previousRows: number }
export class SanityError extends Error {}
export function storeCardmarket(sql: postgres.Sql, prices: CardmarketPrice[], today: string): Promise<StoreResult>;
export function storeCardTrader(sql: postgres.Sql, rows: (CtMinimum & { printingId: string })[], blueprints: CtBlueprint[], today: string): Promise<StoreResult>;
```

- Tutto in una transazione:
  1. sanità (§Global Constraints) contro il numero di righe correnti, prima di scrivere; se fallisce lancia
     `SanityError` e non tocca nulla;
  2. tabella temporanea con i prezzi del giorno (`COPY` o insert a lotti da 1.000);
  3. storico: `INSERT … SELECT` delle righe nuove o cambiate (`IS DISTINCT FROM` sui valori) e delle righe vuote per le
     chiavi sparite, con `ON CONFLICT (chiave, date) DO UPDATE` per rendere idempotente il secondo giro del giorno;
  4. `DELETE` + `INSERT` della tabella corrente (come lo scambio della fase 1).

- [x] **Step 1:** test d'integrazione che falliscono:
  - primo giro: correnti e storico uguali, sanità saltata;
  - secondo giorno con un prezzo cambiato, uno uguale e uno sparito: storico +2 righe (cambiato e vuota), correnti senza
    lo sparito;
  - stesso giorno ripetuto: nessuna riga in più;
  - sanità: 60 righe dopo 100 → `SanityError`, nulla cambiato;
  - CardTrader: `cardtrader_blueprints` riscritta.
- [x] **Step 2:** `pnpm test:int prices-store`. Atteso: FAIL. Implementa. Atteso: PASS.
- [x] **Step 3:** commit `feat(prices): prezzi correnti e storico dei soli cambiamenti`.

> **Fatto.** Per CardTrader una riga di storico nasce solo se cambiano `min` o `min_zero`: `count` varia ogni giorno con
> le offerte e da solo non vale una riga. Le righe senza `min` non si salvano. Misura sul database locale con la price
> guide reale: primo giro 126.299 righe in 1,2 s, storico di circa 10 MB; secondo giro dello stesso giorno 0,8 s e
> nessuna riga in più; 105.686 stampe collegate a un prezzo Cardmarket.

### Task 6: Job dei prezzi

**Files:**
- Create: `src/lib/server/prices/run-prices.ts`, `worker/prices.ts`, `tests/fixtures/fake-prices.ts`,
  `tests/fixtures/prices/cardtrader/*.json`
- Modify: `package.json` (script `prices`), `scripts/seed-fixtures.ts` (prezzi finti dopo l'import)
- Test: `tests/int/run-prices.test.ts`

**Interfaces:**
- Consumes: Task 2–5, `ensureMonthPartitions`
- Produces:

```ts
export interface PriceSources { cardmarket?: () => Promise<PriceGuide>; cardtrader?: CardTraderClient }
export interface PricesResult { cardmarket: ImportResult; cardtrader: ImportResult }  // ImportResult della fase 1
export function runPrices(deps: { db: Db; sql: postgres.Sql; sources: PriceSources; today: string; healthcheckUrl?: string; fetchImpl?: typeof fetch }): Promise<PricesResult>;
```

- Una fonte assente in `sources` (per esempio senza `CARDTRADER_TOKEN`) dà `skipped` con `error` che spiega perché.
- CardTrader: per ogni espansione, le lingue da chiedere sono quelle delle stampe Scryfall dei set a cui puntano i suoi
  blueprint; foil solo se almeno una di quelle stampe ha `finishes` con `foil`. `info()` prima di tutto (verifica il
  token); un prodotto con valuta ≠ `EUR` → `failed` con "valuta dell'account CardTrader". Un'espansione illeggibile si
  salta e si conta; oltre il 10% di espansioni illeggibili, o con un `401`/`403`, la fonte fallisce.
- Lock: `pg_try_advisory_lock` distinto da quello dell'import; se è preso, entrambe le fonti `skipped`.
- `NOTIFY cards_updated` se almeno una fonte è `succeeded`. Healthcheck: GET se entrambe `succeeded`, `<URL>/fail`
  altrimenti; nessun ping se entrambe `skipped` per lock.
- `worker/prices.ts` come `worker/import.ts`: legge l'ambiente, crea le fonti, stampa il risultato, esce con 1 se una
  fonte è `failed`.
- `fake-prices.ts` produce prezzi coerenti con `tests/fixtures/mini` (alcune stampe con entrambe le fonti, alcune con una
  sola, una con solo copie rovinate, una in italiano).

- [x] **Step 1:** test d'integrazione che falliscono:
  - due fonti finte: due righe `import_runs` (`kind` giusto), correnti scritte, un `NOTIFY`;
  - CardTrader che lancia a metà: `cardmarket` `succeeded`, `cardtrader` `failed`, correnti CardTrader del giorno prima
    intatte, healthcheck su `/fail`;
  - valuta `USD` → `cardtrader` `failed`;
  - nessun token → `cardtrader` `skipped`;
  - lock già preso → entrambe `skipped`, nessuna scrittura.
- [x] **Step 2:** `pnpm test:int run-prices`. Atteso: FAIL. Implementa. Atteso: PASS.
- [x] **Step 3:** `pnpm db:migrate && pnpm seed:fixtures` in locale: le tabelle correnti hanno righe.
- [x] **Step 4:** commit `feat(prices): job notturno dei prezzi`.

> **Fatto.** Seed su database vuoto: 141 prezzi Cardmarket e 643 CardTrader. `seed:fixtures` aggiunge i prezzi finti
> solo subito dopo un import riuscito, mai su un database con dati veri. `pnpm run prices` sul database locale con i
> dati completi: Cardmarket riuscito in circa 5 s (126.299 prezzi), CardTrader `skipped` senza token, codice d'uscita 0.
> `ping` è ora esportato da `run-import.ts` e condiviso.

### Task 7: Conservazione dello storico

**Files:**
- Create: `src/lib/server/prices/retention.ts`
- Modify: `src/lib/server/prices/run-prices.ts` (la chiama alla fine, una volta al giorno)
- Test: `tests/int/retention.test.ts`

**Interfaces:**
- Produces: `export function compactHistory(sql: postgres.Sql, today: string): Promise<{ deleted: Record<PartitionedTable, number> }>;`

- Oltre 12 mesi da `today`:
  - storici a cambiamenti: per ogni chiave e settimana ISO resta solo la riga con la data più alta;
  - `price_snapshots`: restano solo le righe del lunedì.
- Le `DELETE` filtrano su `date` più vecchia di 12 mesi, quindi Postgres tocca solo le partizioni vecchie; le righe
  recenti non vengono lette.

- [x] **Step 1:** test che falliscono: dati sintetici su 14 mesi; dopo la compattazione i mesi recenti sono intatti, i
  vecchi hanno una riga per chiave e settimana (l'ultima) o solo i lunedì; rieseguire non cancella altro.
- [x] **Step 2:** `pnpm test:int retention`. Atteso: FAIL. Implementa. Atteso: PASS.
- [x] **Step 3:** commit `feat(prices): storico giornaliero per 12 mesi, poi settimanale`.

> **Fatto.** La compattazione gira alla fine di ogni giro del job; se fallisce si scrive solo nel log, perché costa
> soltanto spazio e non deve far fallire le fonti.

---

## Milestone D — Indice e ricerca

### Task 8: Prezzi nell'indice

**Files:**
- Modify: `src/lib/query/types.ts` (`cm`, `ct` in `IndexedPrinting`), `src/lib/server/index/build.ts`
- Test: `tests/unit/index/build.test.ts`, `tests/int/index.test.ts`

**Interfaces:**
- Produces: `IndexedPrinting.cm: number | null`, `IndexedPrinting.ct: number | null` (euro); `buildIndex` riceve
  `PriceMap` con `{ eur, usd, cm, ct }`.

- `cm`: `low`, altrimenti `low_foil`, dal join `printings.cardmarket_id = cardmarket_prices_current.id_product`; uguale
  per tutte le lingue della stampa.
- `ct`: `min` non foil, altrimenti foil, da `cardtrader_prices_current` per `printing_id`.

- [x] **Step 1:** test che falliscono: `buildIndex` copia `cm`/`ct` sulle stampe giuste; due stampe di lingue diverse
  con lo stesso `cardmarket_id` hanno lo stesso `cm` e `ct` diversi; senza righe correnti i campi sono `null`.
- [x] **Step 2:** `pnpm test build && pnpm test:int index`. Atteso: FAIL. Implementa (una query in più nel
  `Promise.all` di `loadIndex`). Atteso: PASS.
- [x] **Step 3:** `pnpm test:bench`: il p95 non peggiora di oltre 1 ms.
- [x] **Step 4:** commit `feat(index): prezzi Cardmarket e CardTrader sulle stampe`.

> **Fatto.** Due query in più in `loadIndex`, una per fonte. `Price` ha `cm` e `ct` facoltativi, così le mappe dei
> prezzi esistenti restano valide. Benchmark su tre coppie alternate prima/dopo: p95 18,2–19,3 ms prima, 18,0–18,4 ms
> dopo; le prime misure (fino a 34 ms) erano rumore di una macchina carica.

### Task 9: Operatori `cm`, `ct` e ordinamenti

**Files:**
- Modify: `src/lib/query/operators/printing.ts` (`priceOperator` accetta `'cm' | 'ct'`), `src/lib/query/compile.ts`
  (`OrderKey`), `src/lib/server/search/search.ts` (`SORT_KEYS`), `src/lib/ui/syntax.ts`, `src/lib/ui/filters.ts`,
  `messages/*.json`
- Test: `tests/unit/query/*.test.ts`, `tests/unit/search/*.test.ts`, `tests/unit/ui/syntax.test.ts`

- `cm`/`ct` si comportano come `eur` (basta una stampa; nessun fallback foil, già fatto nell'indice). `order:cm` e
  `order:ct` usano il valore più basso tra le stampe visibili; senza prezzo in fondo.
- La guida alla sintassi aggiunge una riga per `cm` e una per `ct`, con esempio; il pannello filtri aggiunge i due
  ordinamenti.

- [x] **Step 1:** test che falliscono: `cm<1`, `ct>=2`, `lang:it ct<1`, `-ct<1`, `order:ct dir:desc`, valore non
  numerico → errore con posizione; `suggestKey('ctt')` propone `ct`.
- [x] **Step 2:** `pnpm test`. Atteso: FAIL. Implementa. Atteso: PASS. `pnpm test:compat` (se c'è il database) non
  cambia.
- [x] **Step 3:** commit `feat(query): operatori cm e ct, order:cm e order:ct`.

> **Fatto, con una differenza dalla specifica (§6.2).** `order:cm` e `order:ct` ordinano per il prezzo della stampa
> mostrata nella riga, come già fa `order:eur` (e Scryfall), non per il minimo tra tutte le stampe visibili: così i tre
> ordinamenti di prezzo si comportano allo stesso modo, e con un filtro `ct<…` la stampa mostrata è comunque una che lo
> soddisfa. Il test su `suggestKey('ctt')` è stato tolto: con le chiavi finte del registro di test il risultato dipende
> dagli spareggi, non da `ct`; la registrazione di `cm` e `ct` è verificata dal test della guida alla sintassi.

---

## Milestone E — Pagine e API

### Task 10: Sezione prezzi della pagina carta e link ai negozi

**Files:**
- Create: `src/lib/server/prices/links.ts`, `src/lib/ui/PriceTable.svelte`
- Modify: `src/env.ts` (`CARDMARKET_AFFILIATE_PARAMS`, `CARDTRADER_AFFILIATE_PARAMS`, private, facoltative),
  `src/lib/server/pages/card.ts`, `src/lib/ui/card-page.ts`, `src/routes/card/[set]/[number]/[[lang]]/+page.svelte`,
  `messages/*.json`
- Test: `tests/unit/prices/links.test.ts`, `tests/int/card-page.test.ts`

**Interfaces:**
- Produces:

```ts
export function shopLinks(p: { cardmarketId: number | null; blueprintId: number | null; name: string }, locale: 'it' | 'en', affiliate: { cardmarket?: string; cardtrader?: string }): { cardmarket: string; cardtrader: string; sponsored: { cardmarket: boolean; cardtrader: boolean } };
export interface PrintingPrices {
	cardmarket: { low: number | null; trend: number | null; avg30: number | null; lowFoil: number | null; trendFoil: number | null; avg30Foil: number | null; date: string } | null;
	cardtrader: { lang: { min: number | null; minZero: number | null; minFoil: number | null; minZeroFoil: number | null } | null; anyLang: { min: number | null; minFoil: number | null } | null; date: string } | null;
}
```

- Il loader della pagina carta legge i prezzi della stampa mostrata con una query sulle tabelle correnti (per
  `cardmarket_id`, per `printing_id` e, per "tutte le lingue", per stesso set e numero).
- Link Cardmarket: `https://www.cardmarket.com/<locale>/Magic/Products?idProduct=<id>`; senza id, la ricerca per nome di
  oggi. Link CardTrader: per ora la ricerca per nome (il formato della pagina blueprint si verifica nel Task 13); il
  parametro di affiliazione si aggiunge comunque. `rel="sponsored noopener"` quando c'è affiliazione.
- La tabella delle stampe aggiunge le colonne `CM` e `CT`.

- [x] **Step 1:** test che falliscono: `shopLinks` con e senza affiliazione (parametri già con `?` o `&` gestiti),
  senza `cardmarketId`; pagina carta con prezzi, senza prezzi ("Nessuna offerta"), con solo una fonte.
- [x] **Step 2:** `pnpm test links && pnpm test:int card-page`. Atteso: FAIL. Implementa. Atteso: PASS.
- [x] **Step 3:** controllo visivo nel browser a 1280 px e a 375 px: la tabella non esce dallo schermo.
- [x] **Step 4:** commit `feat(card): sezione prezzi e link diretti ai negozi`.

> **Fatto.** `getPrintingPrices` sta in `pages/card.ts` (con il tipo `PrintingPrices`), il loader della pagina carta la
> chiama dopo `getCardByPrinting` e costruisce i link con `shopLinks`. `externalLinks` (UI) ora dà solo il link a
> Scryfall. Il prezzo Scryfall resta nei dettagli della stampa (EUR · USD) invece di diventare una riga della tabella,
> perché nell'indice non è separato tra normale e foil. Su schermo stretto la tabella scorre dentro il suo riquadro.

### Task 11: Anteprima, API e attribuzione

**Files:**
- Modify: `src/lib/server/pages/preview.ts`, `src/lib/ui/CardPreview.svelte`, `src/lib/server/search/search.ts`
  (righe con `cm`, `ct`), `src/lib/server/api/handlers.ts`, `src/lib/ui/Footer.svelte`, `messages/*.json`
- Test: `tests/int/api.test.ts`, `tests/unit/...` dei componenti toccati

- Anteprima: riga "Cardmarket da X € · CardTrader da Y €", con il prezzo CardTrader nella lingua della stampa mostrata;
  una fonte senza prezzo non compare.
- API: `/api/search` aggiunge `cm`, `ct` a ogni risultato; `/api/cards/[id]` aggiunge `prices` (forma di
  `PrintingPrices`) a ogni stampa.
- Footer: "Prezzi da Cardmarket e CardTrader", con link.

- [x] **Step 1:** test che falliscono sulle nuove chiavi delle API e sull'anteprima.
- [x] **Step 2:** implementa. `pnpm test && pnpm test:int`. Atteso: PASS.
- [x] **Step 3:** commit `feat(ui): prezzi nell'anteprima e nelle API, attribuzione`.

> **Fatto, con una semplificazione (specifica §7.4).** In `/api/cards/[id]` ogni stampa riceve `cm` e `ct` (i minimi
> dell'indice), non l'oggetto `prices` completo: costruirlo per ogni stampa vorrebbe dire una query per stampa, e per
> le carte molto ristampate sono migliaia. I dettagli completi restano nella pagina carta. Anche i risultati di
> `/api/search` hanno `cm` e `ct`.

### Task 12: Test end-to-end

**Files:**
- Modify: `tests/e2e/global-setup.ts` (dopo l'import, `runPrices` con le fonti finte), `tests/e2e/search.spec.ts`

- [x] **Step 1:** test:
  - la pagina di una carta con prezzi mostra la sezione con Cardmarket e CardTrader;
  - una carta senza prezzi mostra "Nessuna offerta";
  - `ct<1` dalla barra di ricerca restituisce solo carte con un prezzo CardTrader sotto 1 €;
  - l'anteprima mostra la riga dei prezzi.
- [x] **Step 2:** `pnpm test:e2e`. Atteso: PASS.
- [x] **Step 3:** commit `test(e2e): prezzi nella pagina carta e ricerca ct`.

> **Fatto.** Il setup degli e2e esegue `runPrices` con le fonti finte dopo l'import; 16 test e2e verdi. A fine
> Milestone E: 575 test unitari, 123 d'integrazione, `check` e `lint` puliti.

---

## Milestone F — Deploy e primo giro reale

### Task 13: Verifiche sui dati reali

Richiede `CARDTRADER_TOKEN` (account in euro) nel `.env` locale. Senza token, fermati e chiedilo al proprietario del
sito.

- [x] **Step 1:** registra in `tests/fixtures/prices/cardtrader/` una risposta reale di `/info`, `/expansions` (estratto),
  `/blueprints/export` e `/marketplace/products` per un set piccolo con stampe in più lingue. Togli dati personali dei
  venditori (username) prima di salvarle.
- [x] **Step 2:** confronta con le fixture inventate dei Task 3–6: valori di `condition`, codici `mtg_language`, campo
  valuta di `/info`, forma dell'URL della pagina di un blueprint sul sito. Correggi costanti e test dove differiscono.
- [x] **Step 3:** `pnpm run prices` sul database locale con i dati completi. Annota in questo piano: durata, richieste,
  righe per fonte, stampe collegate, blueprint scartati per tipo, coppie con `min` vuoto, spazio occupato dalle tabelle
  (`pg_total_relation_size`).
- [x] **Step 4:** se lo spazio stimato per un anno supera i 10 GB (specifica §5.3), fermati e discuti col proprietario
  prima di andare avanti.
- [x] **Step 5:** commit `test(prices): risposte reali di CardTrader e misure del primo giro`.

> **Fatto, 2026-10-28.** Le verifiche hanno trovato quattro problemi, tutti corretti con un test (dettagli in specifica
> §13): blueprint diversi sulla stessa stampa (unione dei minimi), `scryfall_id` con suffisso `-e`, `cardmarket_id`
> presente quasi solo sulle stampe inglesi, e la connessione del lock chiusa da postgres.js dopo 30–60 minuti (crash a
> fine giro). Le offerte non sono limitate a 25; codici lingua e condizioni erano corretti. Il job ora legge 6
> espansioni in parallelo e registra "espansione N di 797".
>
> Misure del giro completo riuscito sul database locale (dati completi):
>
> | | |
> |---|---|
> | Espansioni / richieste | 797 / 7.791, 1 errore HTTP ritentato |
> | Scaricati | 10,1 GB |
> | Durata | 17 min con la cache di CardTrader calda; 95 min a cache fredda (giro precedente) |
> | Righe CardTrader | 480.644 (157.619 foil) su 348.665 stampe; 463.460 con un minimo CardTrader Zero |
> | Per lingua | en 144.576, it 75.217, ja 62.427, es 51.265, fr 49.812, de 49.162, … |
> | Minimi senza copie NM | 88.012 |
> | Scarti | 22.411 senza `scryfall_id` (non singole), 121 id sconosciuti, 26.137 lingue senza stampa, 357 uniti |
> | Spazio | `cardtrader_prices_current` 31 MB, storico del primo giorno 31 MB, blueprint 18 MB (con indici) |
>
> Spazio dello storico (§5.3): il primo giorno è completo (31 MB CardTrader, circa 10 MB Cardmarket); dopo si scrivono
> solo i cambiamenti, quindi la stima resta sotto i 10 GB l'anno. Il dato da tenere d'occhio è il volume scaricato:
> 10 GB a notte da CardTrader, da citare quando si chiede a CardTrader il permesso d'uso. Se è troppo, la rotazione su 7
> notti (un settimo delle espansioni a notte) lo porta a circa 1,5 GB.

---

### Task 14: Deploy

**Files:**
- Modify: `deploy/crontab` (`0 5 * * * node /app/worker/prices.ts`), `deploy/docker-compose.prod.yml` (variabili al
  `worker` e all'`app`), `deploy/.env.example`, `.env.example`, `docs/deploy.md`, `README.md`

- `docs/deploy.md`: come creare il token CardTrader e impostare l'account in euro; check healthchecks.io "Tapped prices"
  (periodo 1 giorno, grace 26 ore); variabili di affiliazione; cosa fare se CardTrader nega l'uso dei prezzi (togliere il
  token).
- README: `pnpm run prices`, `CARDTRADER_TOKEN`.

- [x] **Step 1:** aggiorna i file; `docker compose -f deploy/docker-compose.prod.yml config` non dà errori.
- [x] **Step 2:** `pnpm check && pnpm lint && pnpm test && pnpm test:int && pnpm test:e2e`. Atteso: tutto PASS.
- [x] **Step 3:** commit `chore(deploy): job dei prezzi alle 05:00 UTC`.

> **Fatto, 2026-10-28, con il giro CardTrader completo ogni notte** (non la rotazione). `docs/deploy.md` ha una sezione
> "Prezzi" (token, EUR, permesso di CardTrader con il volume di 10 GB a notte, come spegnere la fonte, healthcheck,
> affiliazione, finestra 03:30–06:45 UTC senza deploy) e il primo giro dei prezzi tra i passi del primo deploy.
> I test d'integrazione avviano ora il container Postgres in un `beforeAll` (limite 120 s): avviato dentro il primo
> test, con 14 file in parallelo superava a volte i 30 s del test. Verifica finale: 581 unit, 125 integrazione (due
> giri), 16 e2e, `check` e `lint` puliti. Fase 2 completa.

---

## Copertura della specifica

| Specifica | Task |
|---|---|
| §3.1 Cardmarket | 2, 13 |
| §3.2 CardTrader | 3, 4, 6, 13 |
| §3.3 collegamento con le stampe | 4, 8 |
| §4 job | 6, 14 |
| §5.1–5.2 tabelle e storico | 1, 5 |
| §5.3 conservazione | 7, 13 (misura) |
| §6 ricerca | 8, 9 |
| §7.1 pagina carta | 10 |
| §7.2 anteprima | 11 |
| §7.3 link e affiliazione | 10, 13 |
| §7.4 API | 11 |
| §8 attribuzione e conformità | 11, 14 (azioni del proprietario in `docs/deploy.md`) |
| §9 test | ogni task, 12 |
| §10 deploy | 14 |
