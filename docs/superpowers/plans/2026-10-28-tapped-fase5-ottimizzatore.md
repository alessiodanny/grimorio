# Tapped fase 5 — Piano di implementazione: ottimizzatore d'acquisto

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** da una lista di carte (incollata o le mancanti di un deck) al carrello CardTrader più economico, spedizioni
incluse, con i confronti «carta per carta», «venditore unico», Zero e Cardmarket.

**Architecture:** il job dei prezzi, oltre ai minimi, salva le offerte ammesse dei venditori UE (`cardtrader_offers`,
riscritta ogni notte) e i venditori con i metodi di spedizione (`cardtrader_sellers`, letti a rotazione). L'ottimizzatore
è TypeScript puro in `src/lib/buy/` (modello delle spedizioni, greedy + ricerca locale, confronti); il server
(`src/lib/server/buy/`) trasforma la lista in carte con l'indice, legge le offerte da Postgres e prepara il risultato
per la pagina `/buy`.

**Tech Stack:** quello delle fasi precedenti; nessuna dipendenza nuova.

**Spec:** `docs/superpowers/specs/2026-10-28-tapped-fase5-ottimizzatore-acquisto-design.md`. Dove la specifica fissa
un valore, vale la specifica.

## Global Constraints

- Prezzi in **centesimi interi** ovunque fino alla formattazione.
- L'ottimizzatore è deterministico: stessi dati, stesso risultato (a parità decide l'id del venditore).
- Nessuna lista salvata o registrata.
- Ogni testo visibile in italiano e inglese (`messages/*.json`).
- Il deck privato di un altro non deve mai finire nella pagina, neanche come conteggio.
- TDD: test prima del codice per tutta la logica di calcolo.

## Tasks

### Task 1: Modello delle spedizioni

**Files:** Create `src/lib/buy/types.ts`, `src/lib/buy/shipping.ts`; Test `tests/unit/buy/shipping.test.ts`

```ts
export interface ShippingMethod {
	id: number; name: string; tracked: boolean; days: [number, number] | null;
	freeQuantity: number | null; freePrice: number | null; maxSubtotal: number | null;
	costs: Array<{ from: number; to: number; price: number }>;   // grammi, centesimi
}
export const parcelGrams = (copies: number) => 12 + 2 * copies;
export function shippingFor(methods: ShippingMethod[], copies: number, subtotal: number,
	opts: { trackedOnly: boolean }): { method: ShippingMethod; cost: number } | null;
export function parseShippingMethods(json: unknown): ShippingMethod[];   // dalla risposta di CardTrader
```

- [x] Test: fascia giusta con fasce non ordinate; limite di subtotale; soglie gratuite (quantità e prezzo); solo
  tracciate; nessun metodo ammesso → `null`; parsing con campi mancanti o strani.
- [x] Implementazione; commit.

### Task 2: Ottimizzatore

**Files:** Create `src/lib/buy/optimize.ts`, `src/lib/buy/compare.ts`; Test `tests/unit/buy/optimize.test.ts`,
`tests/unit/buy/compare.test.ts`

```ts
export interface Offer { id: number; cardKey: string; sellerId: number; price: number; quantity: number; }
export interface Seller { id: number; methods: ShippingMethod[]; }
export interface Demand { cardKey: string; copies: number; }
export interface Plan {
	total: number; cards: number; shipping: number;
	parcels: Array<{ sellerId: number; method: ShippingMethod; cost: number; subtotal: number;
		items: Array<{ offerId: number; copies: number }> }>;
	unfilled: Array<{ cardKey: string; copies: number }>;
}
export function optimize(demand: Demand[], offers: Offer[], sellers: Map<number, Seller>,
	opts: { trackedOnly: boolean; timeLimitMs?: number; now?: () => number }): Plan;
export function cheapestPerCard(...): Plan;   // partenza A, anche confronto
export function singleSeller(...): Plan & { missing: number } | null;
```

- [x] Test: casi a mano (consolidare conviene, non conviene, soglia gratuita che cambia la scelta, quantità limitate,
  copie non coperte); brute force su 40 istanze casuali a seme fisso (≤ 5 venditori, ≤ 4 carte): ottimo o entro il 3%;
  mai peggio della partenza A; determinismo; tempo massimo rispettato.
- [x] Implementazione; commit.

### Task 3: Offerte e venditori dal client CardTrader

**Files:** Modify `src/lib/server/prices/cardtrader-client.ts`; Test `tests/unit/prices/cardtrader-client.test.ts`

- [x] `CtProduct` con `seller: { id, username, country, pro }` e `zero` (già c'è); `shippingMethods(username)` che
  restituisce `ShippingMethod[]` via `parseShippingMethods`.
- [x] Test con risposte finte; commit.

### Task 4: Selezione delle offerte da salvare

**Files:** Create `src/lib/server/prices/cardtrader-offers.ts`; Test `tests/unit/prices/cardtrader-offers.test.ts`

- [x] `EU_COUNTRIES`, `conditionCode()`, `selectOffers(products, { language, foil })`: ammesse (spec §4.1), tagliate
  8/4/2 per fascia di condizione, ordinate per prezzo.
- [x] Test; commit.

### Task 5: Tabelle

**Files:** Modify `src/lib/server/db/tables.ts`; Create migration `0009_buy`

- [x] `cardtrader_offers` (indice `printing_id, foil`) e `cardtrader_sellers` come da spec §4; migrazione generata con
  drizzle-kit; commit.

### Task 6: Il job salva offerte e venditori

**Files:** Modify `src/lib/server/prices/run-prices.ts`; Create `src/lib/server/prices/offers-store.ts`; Test
`tests/int/prices-offers.test.ts`

- [x] Tabella `UNLOGGED` di appoggio creata all'inizio del giro CardTrader; le offerte di ogni espansione mappate sulle
  stampe e inserite subito; i venditori in una mappa.
- [x] Alla fine, nella stessa transazione dei prezzi: controllo di sanità 70%, scambio, upsert venditori, cancellazione
  di quelli non visti da 30 giorni.
- [x] Metodi di spedizione a rotazione (≤ 3.000, più vecchi di 7 giorni); errori contati, non fatali.
- [x] Conteggi nuovi in `counts`; test di integrazione con il client finto; commit.

### Task 7: Backup e documentazione del job

**Files:** Modify `deploy/backup.sh`, `docs/deploy.md`

- [x] `--exclude-table-data=cardtrader_offers`; in `deploy.md` i conteggi nuovi, la rotazione delle spedizioni, il
  ripristino (rilanciare i prezzi); commit.

### Task 8: Dalle carte richieste alle offerte

**Files:** Create `src/lib/server/buy/candidates.ts`; Test `tests/int/buy-candidates.test.ts`

```ts
export interface BuyFilters { langs: string[]; minCondition: number; foil: 'no' | 'any' | 'only';
	countries: string[] | null; trackedOnly: boolean; budget: number | null; }
export async function loadCandidates(sql, index, demand: Array<{ oracleId: string; copies: number }>, filters):
	Promise<{ offers: CandidateOffer[]; sellers: Map<number, SellerRow>; noShipping: number; date: string | null }>;
```

- [x] Stampe della carta dall'indice (non digitali); offerte per `printing_id = ANY(...)` con foil, condizione, paese;
  taglio a 40 per carta + venditori con ≥ 2 carte; venditori senza metodi esclusi e contati.
- [x] Test con dati seminati; commit.

### Task 9: Servizio dell'ottimizzazione

**Files:** Create `src/lib/server/buy/run.ts`, `src/lib/server/buy/limits.ts`; Test `tests/int/buy-run.test.ts`

- [x] Lista → `parseDeckFile` + `resolveNames` (main, comandante, side; maybe esclusa); limiti 150/250; rate limit 20/10
  min; candidati; `optimize` e confronti; Cardmarket di riferimento dall'indice; risultato serializzabile per la pagina
  (venditori, stampe con nome, set, numero, lingua, link).
- [x] Lista dal deck (`deckList(db, index, deckId, user)`): mancanti per il proprietario con collezione, altrimenti
  tutte tranne le terre base; deck privato di altri → `null`.
- [x] Test; commit.

### Task 10: Pagina `/buy`

**Files:** Create `src/routes/buy/+page.server.ts`, `src/routes/buy/+page.svelte`, `src/lib/ui/BuyResult.svelte`;
Modify `messages/it.json`, `messages/en.json`, `src/routes/deck/[id]/[[slug]]/+page.svelte`, home e navigazione

- [x] `load` (lista dal deck con `?deck=`), action `optimize`; form con filtri, risultato, errori; pulsante sul deck;
  voce nella home («Non solo ricerca»); commit.

### Task 11: End-to-end

**Files:** Modify `tests/e2e/global-setup.ts`; Create `tests/e2e/buy.spec.ts`

- [x] Offerte e venditori seminati; lista incollata → pacchi e confronti; dal deck; commit.

### Task 12: Chiusura

- [x] `pnpm check`, `lint`, `test`, `test:int`, `test:e2e`; deviazioni nella specifica (§14); memoria aggiornata.

## Fatto (2026-10-28)

- Task 1-2: `src/lib/buy/` (`types.ts`, `shipping.ts`, `optimize.ts`). Niente `compare.ts`: «carta per carta» e
  «venditore unico» sono in `optimize.ts`, Zero e Cardmarket in `src/lib/server/buy/run.ts`. Alla ricerca locale si
  sono aggiunte due mosse (sposta una copia, sposta tutte le copie di una carta) e una spinta fuori dal minimo locale:
  sulle 229 istanze casuali risolvibili (seed 1-300) trova sempre l'ottimo esatto. Su 1.500 venditori: 60 carte in
  ~0,5 s, 100 in ~0,7 s; 150 carte / 223 copie usano tutti i 2 s.
- Task 3-6: client con venditore e `/shipping_methods`; selezione 8/4/2 dei soli venditori UE; tabelle `0009_buy`;
  il job scrive le offerte in `cardtrader_offers_next` (UNLOGGED) e a fine giro la rinomina. Prova su dati veri
  (DSK, FDN, BLB, MH3, OTJ, inglese e italiano): 33.745 offerte, 1.528 venditori UE, tutte le spedizioni lette in
  286 s senza errori.
- Task 7: backup senza i dati di `cardtrader_offers`; guida aggiornata.
- Task 8-9: `candidates.ts` e `run.ts`, 7 test di integrazione.
- Task 10: pagina `/buy`, `BuyResult.svelte`, pulsante sul deck (nascosto se non manca niente), riquadro nella home.
  Le righe mostrano il totale e, con più copie, il prezzo dell'una. Paesi: un solo paese o tutta l'UE.
- Task 11: `tests/e2e/buy.spec.ts`, 3 test sui prezzi finti (venditori in `tests/fixtures/fake-prices.ts`).
