# Fase 10 parte F — Lista dei desideri: piano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** una lista dei desideri per chi ha un account: «Desidero» dalla pagina della carta (stampa qualsiasi o questa
stampa, normale o foil), soglie facoltative «sotto X €» e «scende di Y%», un controllo ogni notte dopo i prezzi che
segna una volta sola le carte sotto soglia, la pagina `/wishlist` e «Compra queste carte» verso l'ottimizzatore.

**Architecture:** una tabella `wishlist_items` con le soglie e lo stato dell'avviso (`triggered`, `triggered_at`). Le
regole (quale prezzo, quando una soglia è vera, quando scatta e quando si riarma) sono funzioni pure in
`src/lib/wishlist/`. Il controllo notturno (`checkWishlist`) gira nel job dei prezzi dopo CardTrader e legge i prezzi in
SQL. La pagina e la scheda carta leggono i prezzi di oggi dall'indice. **Decisione del proprietario (2026-11-06): F
prima di E.** Quando una soglia scatta lo si vede solo sulla pagina della lista; la parte E leggerà `triggered_at` per
il centro avvisi e le push, e sposterà `checkWishlist` nel proprio passo `worker/alerts.ts`.

**Tech Stack:** SvelteKit, Svelte 5, Drizzle + `pnpm db:generate`, postgres.js, Paraglide, Vitest (unit; int con
Docker), Playwright.

**Spec:** `docs/superpowers/specs/2026-11-05-tapped-fase10-macro-aggiornamento-design.md` §8 (parte F), §2 (vincoli
comuni), §7.4 (quando partono gli avvisi), §11 (test F).

## Global Constraints

- Prezzo controllato: **minimo CardTrader Near Mint** (`ct`/`ctFoil` dell'indice, `cardtrader_prices_current.min` in SQL: è già NM o migliore). «Questa stampa»: la stampa scelta, nella sua lingua. «Stampa qualsiasi»: la più economica tra le stampe **in inglese** e non digitali.
- Finiture: normale o foil, solo quelle che esistono (`finishes`; `etched` conta come foil, come il `foil` di CardTrader). «Stampa qualsiasi»: foil se almeno una stampa inglese ha foil o etched.
- Condizioni facoltative, anche entrambe: **sotto X €** (prezzo < X) e **scende di Y%** rispetto al prezzo base (prezzo ≤ base × (1 − Y/100)). Con entrambe basta una delle due *(nostra scelta: due avvisi indipendenti)*. Senza condizioni nessun avviso.
- Prezzo base = il prezzo CardTrader al momento dell'aggiunta; senza prezzo, il primo prezzo CardTrader che compare dopo (quella notte fissa il base e non fa scattare il calo).
- Scatta **una volta sola**, quando la condizione diventa vera; si riarma quando torna falsa. Senza prezzo CardTrader: nessun avviso e lo stato non cambia. Cambiare le soglie riarma.
- Il controllo gira solo con i prezzi CardTrader **di oggi** (`max(date)` di `cardtrader_prices_current` = oggi), dopo i prezzi; se fallisce non fa fallire il job; rilanciato lo stesso giorno non fa scattare niente due volte.
- Pagina `/wishlist` (dal menu dell'utente, solo il proprietario, `private, no-store`): miniatura, nome, stampa o «Qualsiasi stampa», finitura, soglie, prezzo CardTrader NM, trend Cardmarket come riferimento; il segno di andamento solo per «questa stampa», accanto al trend Cardmarket.
- Senza prezzo CardTrader la riga mostra il trend Cardmarket come riferimento e lo dice.
- «Compra queste carte» → `/buy?wishlist=1`: una copia per nome; la pagina dell'ottimizzatore dice che stampa e finitura della lista non vengono imposte.
- Pagina carta: «Desidero»; senza account porta al login e poi torna alla carta. Se la carta è già in lista lo dice e permette di modificarla.
- Limite: **200 carte** per persona. Una sola riga per carta + stampa (o qualsiasi) + finitura: aggiungerla di nuovo la modifica.
- Cancellare l'account cancella la lista (FK `ON DELETE CASCADE`); la lista è nel file dei dati dell'account; la pagina della privacy la nomina.
- Testi in `messages/it.json` e `messages/en.json` (poi `pnpm paraglide`). Il verso di un prezzo mai dal solo colore.

## Review Focus

1. Una carta della lista sparita dall'indice: la riga resta con il suo nome, senza prezzo e senza errore; il controllo notturno la salta. Test nei Task 4 e 6.
2. «Questa stampa» di una stampa che esiste solo foil: la scheda offre solo foil, e l'API rifiuta «normale» (400). Test nel Task 4.
3. La stessa carta aggiunta due volte con la stessa stampa e finitura: una riga sola, aggiornata (anche con «qualsiasi stampa», dove `printing_id` è NULL). Test nel Task 1.
4. Il job dei prezzi rilanciato lo stesso giorno, o con CardTrader fallito: niente scatta due volte, niente scatta su prezzi vecchi. Test nel Task 3.
5. Soglie scritte come «4,50», «4.5», vuote, 0 o negative: 450 centesimi, 450, nessuna soglia, rifiutata, rifiutata. Test nel Task 2.

---

### Task 1: La tabella e il repository

**Files:** `src/lib/server/db/tables.ts` (+ `pnpm db:generate --name wishlist`, prettier su `src/lib/server/db/migrations/meta`), create `src/lib/server/wishlist/repo.ts`, `src/lib/server/wishlist/limits.ts`; `src/lib/server/auth/users.ts` (`exportUser`); tests `tests/int/wishlist-repo.test.ts`, `tests/int/accounts-schema.test.ts` (se elenca le tabelle), `tests/int/account.test.ts` (export).

**Interfaces — Produces:**
- Tabella `wishlist_items`: `id serial` PK; `user_id uuid` FK `users` `ON DELETE CASCADE`; `oracle_id uuid`; `printing_id uuid NULL` (NULL = qualsiasi stampa); `foil boolean`; `card_name text`; `below_cents integer NULL` (CHECK > 0); `drop_percent smallint NULL` (CHECK 1–90); `base_cents integer NULL`; `price_cents integer NULL`, `price_date date NULL` (ultimo controllo); `triggered boolean DEFAULT false`; `triggered_at timestamptz NULL` (l'ultima volta che è scattato: la parte E lo legge); `added_at`, `updated_at`. Indice unico `(user_id, oracle_id, printing_id, foil) NULLS NOT DISTINCT`; indice `(user_id)`.
- `WISHLIST_LIMITS = { items: 200, belowMaxCents: 10_000_000, dropMin: 1, dropMax: 90 }`.
- `interface WishInput { oracleId: string; printingId: string | null; foil: boolean; cardName: string; belowCents: number | null; dropPercent: number | null; baseCents: number | null }`.
- `saveWish(db, userId, input: WishInput): Promise<{ result: 'ok'; id: number } | { result: 'limit' }>` — inserisce, o aggiorna la riga con la stessa chiave: soglie nuove, `triggered = false`; il `base_cents` esistente resta (il calo si misura dall'aggiunta) salvo che fosse NULL.
- `removeWish(db, userId, id: number): Promise<boolean>`; `listWishlist(db, userId): Promise<WishlistRow[]>` (più recenti prima); `wishesOfOracle(db, userId, oracleId): Promise<WishlistRow[]>`. `WishlistRow = typeof wishlistItems.$inferSelect`.
- `exportUser` aggiunge `wishlist: [{ cardName, printingId, set, cn, foil, belowCents, dropPercent, addedAt }]`.

- [ ] **Step 1: failing tests** — `saveWish` due volte con la stessa chiave → una riga, soglie dell'ultima, `triggered` torna false, `base_cents` del primo; con `printingId: null` due volte → una riga (NULLS NOT DISTINCT); stessa carta foil e non foil → due righe; la 201ª → `limit`; `removeWish` di un altro utente → false; cancellare l'utente cancella le righe; `exportUser(...).wishlist` contiene la riga.
- [ ] **Step 2: run, expect FAIL** — `pnpm exec vitest run --project int tests/int/wishlist-repo.test.ts tests/int/account.test.ts`.
- [ ] **Step 3: implement** — upsert con `ON CONFLICT` sull'indice unico; limite contato nella stessa transazione con `SELECT … FOR UPDATE` sull'utente come `createDeck`.
- [ ] **Step 4: run, expect PASS**; poi `pnpm test:int` (i test di schema che elencano le colonne si aggiornano).
- [ ] **Step 5: commit** `feat(wishlist): tabella e repository della lista dei desideri`.

### Task 2: Le regole (puro)

**Files:** create `src/lib/wishlist/rules.ts`; test `tests/unit/wishlist/rules.test.ts`.

**Interfaces — Produces:**
```ts
export interface WishPrice {
	ct: number | null;        // EUR, minimo CardTrader NM: il prezzo degli avvisi
	cmTrend: number | null;   // EUR, trend Cardmarket di riferimento
	trend: PriceTrend | null; // solo «questa stampa»
	printing: IndexedPrinting | null; // quella del prezzo (la più economica per «qualsiasi»)
}
export function wishPrice(card: IndexedCard, printingId: string | null, foil: boolean): WishPrice
export function foilChoices(card: IndexedCard, printingId: string | null): { nonfoil: boolean; foil: boolean }
export function thresholdMet(t: { belowCents: number | null; dropPercent: number | null; baseCents: number | null }, priceCents: number): boolean
export function nextAlert(row: { triggered: boolean; baseCents: number | null; belowCents: number | null; dropPercent: number | null }, priceCents: number | null):
	{ triggered: boolean; fires: boolean; baseCents: number | null }
export function parseEuroCents(value: string): number | null | 'invalid'
export function parsePercent(value: string): number | null | 'invalid'
```
- `wishPrice`: «questa stampa» → `ct`/`ctFoil`, `trendPrice`/`trendPriceFoil`, `priceTrend`/`priceTrendFoil` della stampa; «qualsiasi» → tra le stampe `lang === 'en'` e non digitali, quella con il `ct` (o `ctFoil`) più basso; `cmTrend` di quella, o se nessuna ha un prezzo CardTrader il trend Cardmarket più basso tra le inglesi; `trend: null`.
- `nextAlert`: senza prezzo → stato com'è, `fires: false`; base NULL → `baseCents = price`, e solo «sotto X €» può scattare; condizione vera e non `triggered` → `triggered: true, fires: true`; vera e già `triggered` → niente; falsa → `triggered: false`.
- `parseEuroCents`: `''` → null; `'4,50'`/`'4.5'` → 450; `'0'`, `'-1'`, `'abc'`, oltre `belowMaxCents` → `'invalid'`. `parsePercent`: `''` → null; interi 1–90; il resto `'invalid'`.

- [ ] **Step 1: failing tests** — una carta costruita con `tests/unit/query/fixtures.ts` con tre stampe (en ct 3,00; en ct 2,00 foil-only; it ct 1,00): «qualsiasi» normale → 3,00 (l'italiana non conta, la foil-only non ha normale), foil → 2,00; «questa stampa» italiana → 1,00 con `trend` della stampa; senza `ct` → `ct: null` e `cmTrend` presente. `thresholdMet`: sotto 5 € con 4,99 sì, con 5,00 no; calo 20% da 10 € con 8,00 sì, 8,01 no; senza soglie mai. `nextAlert`: scatta una volta (due chiamate con prezzo basso → `fires` true poi false), si riarma (prezzo alto → `triggered` false, poi basso → `fires` true), base NULL → base fissato e il calo non scatta quella volta, prezzo null → stato com'è. `parseEuroCents`/`parsePercent` con i valori della Review Focus 5. `foilChoices` di una stampa foil-only → `{ nonfoil: false, foil: true }`.
- [ ] **Step 2: run, expect FAIL** — `pnpm exec vitest run --project unit tests/unit/wishlist/`.
- [ ] **Step 3: implement**.
- [ ] **Step 4: run, expect PASS**.
- [ ] **Step 5: commit** `feat(wishlist): prezzo controllato, soglie, scatto e riarmo`.

### Task 3: Il controllo di ogni notte

**Files:** create `src/lib/server/wishlist/check.ts`; modify `src/lib/server/prices/run-prices.ts`; tests `tests/int/wishlist-check.test.ts`, `tests/int/run-prices.test.ts`.

**Interfaces — Consumes:** `nextAlert` (Task 2). **Produces:** `checkWishlist(sql, today: string, now?: Date): Promise<{ checked: number; fired: number; date: string | null }>` — `date: null` e nessuna scrittura se `max(cardtrader_prices_current.date) !== today`. `PricesDeps.wishlist?` iniettabile; in `runPrices` dopo i trend e il valore delle collezioni, solo se CardTrader è `succeeded`; un errore si scrive nel log (`Wishlist check failed: …`) e basta.

Il prezzo di ogni riga in SQL: «questa stampa» → `cardtrader_prices_current` di `(printing_id, foil)`; «qualsiasi» → `min(min)` tra le stampe `printings` con lo stesso `oracle_id`, `lang = 'en'`, non digitali, e lo stesso `foil`. Una query per tutte le righe, poi `nextAlert` in TypeScript e un `UPDATE … FROM unnest(…)` in una transazione (`price_cents`, `price_date`, `base_cents`, `triggered`, `triggered_at = now` solo dove `fires`).

- [ ] **Step 1: failing tests** — con prezzi CardTrader di oggi costruiti nel test: soglia «sotto 2 €» con min 150 → `fired: 1`, `triggered_at` scritto; secondo avvio lo stesso giorno → `fired: 0`, `triggered_at` invariato; prezzo che sale a 300 → `triggered` false; poi 150 → scatta di nuovo. «Qualsiasi stampa»: prende la stampa inglese più economica e ignora una non inglese più economica. Base NULL → la prima notte con un prezzo scrive `base_cents`. Prezzi di ieri → `{ date: null }` e nessuna riga cambiata. Una riga di una carta senza stampe → nessun errore, prezzo null. `run-prices.test.ts`: con CardTrader fallito `deps.wishlist` non viene chiamato; un `deps.wishlist` che lancia non fa fallire il job.
- [ ] **Step 2: run, expect FAIL** — `pnpm exec vitest run --project int tests/int/wishlist-check.test.ts tests/int/run-prices.test.ts`.
- [ ] **Step 3: implement**.
- [ ] **Step 4: run, expect PASS**.
- [ ] **Step 5: commit** `feat(wishlist): controllo delle soglie dopo i prezzi`.

### Task 4: L'API della lista

**Files:** `src/lib/server/api/me.ts` (`saveWishApi`, `removeWishApi`), create `src/routes/api/me/wishlist/+server.ts` (`PUT`, `DELETE`); tests `tests/int/api-me.test.ts`, `tests/int/permissions.test.ts` (aggiungere `wishlist` ai `DIRS` e le righe delle rotte).

**Interfaces — Consumes:** `saveWish`, `removeWish` (Task 1); `wishPrice`, `foilChoices`, `parseEuroCents`, `parsePercent` (Task 2). **Produces:**
- `PUT /api/me/wishlist` `{ oracleId, printingId: string | null, foil: boolean, below: string, drop: string }` → 200 `{ id }`; 400 `invalid` (carta sconosciuta, stampa non di quella carta, finitura che non esiste, soglia non valida); 422 `limit`; 503 indice in caricamento. Il `base_cents` è `wishPrice(...).ct` di adesso, in centesimi.
- `DELETE /api/me/wishlist` `{ id }` → 200 `{ ok: true }`, 404 se non è dell'utente.

- [ ] **Step 1: failing tests** — salvataggio con «4,50» → riga con `below_cents 450` e `base_cents` dal `ct` dell'indice; «normale» su una stampa solo foil → 400; stampa di un'altra carta → 400; `drop: '95'` → 400; la stessa carta due volte → stesso `id`; `DELETE` di una riga di un altro → 404; tabella dei permessi: senza sessione 401, un altro utente non tocca le righe.
- [ ] **Step 2: run, expect FAIL** — `pnpm exec vitest run --project int tests/int/api-me.test.ts tests/int/permissions.test.ts`.
- [ ] **Step 3: implement** — `meRoute` come le altre rotte.
- [ ] **Step 4: run, expect PASS**.
- [ ] **Step 5: commit** `feat(wishlist): API della lista dei desideri`.

### Task 5: «Desidero» nella pagina della carta

**Files:** create `src/lib/ui/WishBox.svelte`; modify `src/routes/card/[set]/[number]/[[lang]]/+page.server.ts` (`wishes` del proprietario per questa carta, come `collection`) e `+page.svelte`; `messages/*.json`; test `tests/int/card-page.test.ts`.

**Interfaces — Consumes:** `wishesOfOracle` (Task 1), `foilChoices` (Task 2), `PUT`/`DELETE /api/me/wishlist` (Task 4). **Produces:** `data.wishes: Array<{ id; printingId: string | null; foil; belowCents; dropPercent }> | null` (null senza account).

Il riquadro: senza account un link «Desidero» al login con `next` della pagina (come il link «Accedi» di `+layout.svelte`). Con l'account: se la carta è già in lista, «Nella tua lista dei desideri» con le righe (qualsiasi stampa o questa, finitura, soglie), ognuna modificabile e rimovibile; poi il modulo «Desidero»: `radiogroup` «Stampa qualsiasi» / «Questa stampa», finitura (solo quelle di `foilChoices`), «Sotto (€)» e «Se scende del (%)», facoltativi, e «Aggiungi alla lista» (o «Salva» se la riga c'è già). Un errore lo dice con un toast, come `CollectionBox`.

- [ ] **Step 1: failing test** — `card-page.test.ts`: con un utente che ha la carta in lista, `load` restituisce `wishes` con quella riga; senza utente `wishes: null`; un altro utente non vede le righe del primo.
- [ ] **Step 2: run, expect FAIL** — `pnpm exec vitest run --project int tests/int/card-page.test.ts`.
- [ ] **Step 3: implement** — loader, componente, testi (`wish_*`).
- [ ] **Step 4: run, expect PASS**; `pnpm check`.
- [ ] **Step 5: commit** `feat(wishlist): «Desidero» nella pagina della carta`.

### Task 6: La pagina `/wishlist` e «Compra queste carte»

**Files:** create `src/routes/wishlist/+page.server.ts`, `+page.svelte`, `src/lib/server/pages/wishlist.ts`; modify `src/lib/ui/UserMenu.svelte` (link «Lista dei desideri»), `src/routes/buy/+page.server.ts` e `+page.svelte` (`?wishlist=1`), `src/lib/server/buy/run.ts` (`wishlistBuyList`), `messages/*.json`, `src/routes/privacy` testo `privacy_account`; tests `tests/int/wishlist-pages.test.ts`, `tests/int/buy.test.ts`, `tests/int/permissions.test.ts`.

**Interfaces — Consumes:** Task 1, `wishPrice` (Task 2). **Produces:**
- `wishlistPage(index, rows: WishlistRow[]): WishlistView[]` con `{ id, name, image (small), printing: { set, cn, lang } | null, anyPrinting: boolean, foil, belowCents, dropPercent, ct, cmTrend, trend, triggered, triggeredAt, href, gone: boolean }`; una carta sparita dall'indice → `gone: true`, prezzi null, nome da `card_name`.
- `load` (`requireUser`, `private, no-store`) → `{ items, triggeredCount, limit }`; azioni `save` (`id`, `below`, `drop`: cambia le soglie e riarma) e `remove` (`id`).
- `wishlistBuyList(db, index, userId): Promise<{ text: string; count: number } | null>`: una riga `1 <nome>` per carta distinta (non per stampa), senza le carte sparite; `/buy?wishlist=1` la usa come `?deck=` e la pagina dice «Dalla tua lista dei desideri: stampa e finitura scelte nella lista non vengono imposte.»

Pagina, dall'alto: titolo «Lista dei desideri», «{n} carte sotto la tua soglia» quando ce ne sono; «Compra queste carte»; le righe (miniatura, nome con link, «Qualsiasi stampa» o sigla e numero, finitura, soglie «Sotto 4,50 €» / «Se scende del 20%» o «Nessun avviso», «CardTrader NM: 3,80 €», «Cardmarket trend: 4,10 €» con il `TrendBadge` solo per «questa stampa»; senza CardTrader «Nessun prezzo CardTrader: trend Cardmarket 4,10 € come riferimento»; sotto soglia: «▼ Sotto la tua soglia dal {data}» con freccia e testo); per ogni riga un `<details>` «Modifica» con le due soglie e «Salva», e «Rimuovi». Lista vuota: «La tua lista è vuota: aggiungi le carte dalla loro pagina con «Desidero».» Al limite: «Hai raggiunto il limite di 200 carte.»

- [ ] **Step 1: failing tests** — `wishlist-pages.test.ts`: `load` senza utente → redirect al login; con due righe (una «questa stampa» con `ct`, una carta sparita) → la prima con `ct`, `cmTrend`, `trend`, la seconda `gone: true` senza errore; una riga `triggered` → `triggeredCount 1`; `save` con `below: '3'` scrive 300 e `triggered false`; `remove` di una riga di un altro non cambia niente. `buy.test.ts`: `wishlistBuyList` con la stessa carta in due righe (foil e non) → `1 Lightning Bolt` una volta; il loader con `?wishlist=1` riempie `fields.text` e `wishlist: { count }`. `permissions.test.ts`: righe per `wishlist/+page.server.ts` (`load`, `actions.save`, `actions.remove`, regola `own`).
- [ ] **Step 2: run, expect FAIL** — `pnpm exec vitest run --project int tests/int/wishlist-pages.test.ts tests/int/buy.test.ts tests/int/permissions.test.ts`.
- [ ] **Step 3: implement** — loader, pagina, link nel menu, `?wishlist=1`, testi (`wishlist_*`), frase della privacy («…i tuoi deck, la tua collezione, la tua lista dei desideri con le soglie…»).
- [ ] **Step 4: run, expect PASS**; `pnpm check`.
- [ ] **Step 5: commit** `feat(wishlist): pagina della lista e acquisto delle carte`.

### Task 7: Dal principio alla fine

**Files:** create `tests/e2e/wishlist.spec.ts`; test fixture prezzi se serve (`tests/fixtures/fake-prices.ts` ha già prezzi CardTrader inventati).

- [ ] **Step 1: failing e2e** (utente finto come `budget.spec.ts`): senza account la pagina di Lightning Bolt ha «Desidero» che porta al login e, dopo l'accesso, torna alla carta; con l'account «Questa stampa», «Sotto (€)» `100`, «Aggiungi alla lista» → la scheda dice «Nella tua lista dei desideri»; dal menu «Lista dei desideri» → la riga c'è con «Sotto 100,00 €» e il prezzo CardTrader; «Modifica» → «Se scende del (%)» `20`, «Salva» → «Se scende del 20%»; «Compra queste carte» → `/buy?wishlist=1` con «1 Lightning Bolt» nella lista e la frase su stampa e finitura; «Rimuovi» → lista vuota.
- [ ] **Step 2: run, expect FAIL** — `pnpm exec playwright test tests/e2e/wishlist.spec.ts`.
- [ ] **Step 3: correggere** ciò che l'e2e trova (nessun codice nuovo previsto).
- [ ] **Step 4: run, expect PASS**; poi `pnpm check`, `pnpm lint`, `pnpm test`, `pnpm test:int`, tutta la suite e2e; controllo a occhio di `/wishlist` e della scheda carta a 1280 e 375 px (nessuno scorrimento orizzontale).
- [ ] **Step 5: commit** `test(wishlist): dal «Desidero» all'acquisto`.
