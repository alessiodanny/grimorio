# Fase 10 parte G — Ricerche salvate: piano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** «Salva ricerca» nella pagina dei risultati (con un nome), l'elenco delle ricerche salvate nell'account (rinomina,
cancellazione, avviso sì/no) e in home sotto la barra, e un controllo ogni notte che trova le **carte nuove** (oracle
mai viste prima) che corrispondono alle ricerche con l'avviso acceso.

**Architecture:** l'import registra il giorno in cui vede ogni oracle per la prima volta (`oracle_first_seen`; al primo
avvio tutte le carte esistenti sono «già viste»). Le ricerche stanno in `saved_searches` con la sintassi già tradotta
(`q` dell'URL). Il controllo notturno costruisce un indice di ricerca **solo delle carte nuove** (`loadIndex` con un
filtro) ed esegue su quello ogni ricerca con l'avviso, con lo stesso `search()` del sito. **Come per F (decisione del
proprietario del 2026-11-06), G viene prima di E:** le carte nuove trovate restano segnate sulla ricerca e si vedono
nell'account e in home; la parte E leggerà `new_at` per il centro avvisi e le push, e sposterà il controllo nel proprio
passo `worker/alerts.ts`.

**Tech Stack:** SvelteKit, Svelte 5, Drizzle + `pnpm db:generate`, postgres.js, Paraglide, Vitest (unit; int con
Docker), Playwright.

**Spec:** `docs/superpowers/specs/2026-11-05-tapped-fase10-macro-aggiornamento-design.md` §9 (parte G), §2 (vincoli
comuni), §7.4 (quando partono gli avvisi), §11 (test G), §12 (come caricare l'indice fuori da SvelteKit: lasciato a noi).

## Global Constraints

- «Salva ricerca» nella pagina dei risultati, solo con un account, con un nome **fino a 60 caratteri** (vuoto: i primi 60 caratteri della ricerca).
- Si salva la **sintassi già tradotta**, cioè il `q` dell'URL dei risultati (quella che la pagina mostra); mai la frase in linguaggio naturale; non si ritraduce.
- Si salva solo una ricerca valida: non vuota e senza errori di sintassi.
- Dove: nell'account (elenco con rinomina, cancellazione, avviso sì/no) e in home, sotto la barra, come link ai risultati, per chi ha un account.
- Avviso facoltativo (spento alla creazione *(nostra scelta: niente avvisi non chiesti)*): solo **carte nuove**, cioè oracle che compaiono per la prima volta nel database; le ristampe di carte vecchie non contano.
- Al primo avvio tutte le carte esistenti sono segnate come già viste. Una ricerca appena salvata non segnala le carte che c'erano già quando è stata salvata.
- Contenuto: «3 nuove carte per Draghi rossi», con l'elenco delle carte nuove (fino a 20) e i link alle loro pagine. Restano segnate finché la persona non le segna come viste («Ho visto») *(nostra scelta, finché non c'è il centro avvisi di E)*.
- Il controllo gira ogni notte nel job dei prezzi, dopo l'import; se fallisce non fa fallire il job; rilanciato lo stesso giorno, o dopo una notte saltata, non conta due volte e non perde carte.
- Limite: **20 ricerche salvate** per persona. Solo il proprietario le vede; cancellare l'account le cancella; sono nel file dei dati dell'account; la privacy le nomina.
- Testi in `messages/it.json` e `messages/en.json` (poi `pnpm paraglide`).

## Review Focus

1. Una ristampa di una carta vecchia (stampa nuova, oracle già visto): nessuna carta nuova per le ricerche che la trovano. Test nel Task 4.
2. Il primo import dopo il rilascio, su un database già pieno: nessuna carta «nuova». Test nel Task 1.
3. Il controllo rilanciato lo stesso giorno, o dopo una notte saltata: nessun doppione, nessuna carta persa. Test nel Task 4.
4. Una ricerca salvata con una sintassi che nel frattempo dà errore, o vuota: il controllo la salta senza fermarsi. Test nel Task 4.
5. Salvare dalla pagina di una frase in linguaggio naturale: si salva la sintassi (`q`), non la frase (`ai`). Test nel Task 5.

---

### Task 1: Il giorno in cui una carta compare

**Files:** `src/lib/server/db/tables.ts` (+ `pnpm db:generate --name oracle_first_seen`, prettier su `migrations/meta`), create `src/lib/server/import/first-seen.ts`, modify `src/lib/server/import/run-import.ts`; tests `tests/int/first-seen.test.ts`, `tests/int/import.test.ts`.

**Interfaces — Produces:**
- Tabella `oracle_first_seen`: `oracle_id uuid` PK (nessuna FK: l'import riscrive `oracle_cards`), `first_seen date NULL` — NULL = c'era già al primo avvio.
- `recordFirstSeen(sql, today: string): Promise<{ added: number; baseline: boolean }>`: inserisce gli oracle di `oracle_cards` che non ci sono (`ON CONFLICT DO NOTHING`); se la tabella era vuota li inserisce con `first_seen NULL` (`baseline: true`), altrimenti con `today`.
- `runImport` la chiama dopo `swapStaging`, solo con l'import riuscito.

- [ ] **Step 1: failing tests** — `first-seen.test.ts` sul database del seed: prima chiamata → `baseline: true`, tutte le righe `first_seen IS NULL`; una riga nuova in `oracle_cards` → seconda chiamata `{ added: 1, baseline: false }` con `first_seen = today`; terza chiamata → `added: 0`. `import.test.ts`: dopo un import riuscito `oracle_first_seen` ha tante righe quanti gli oracle.
- [ ] **Step 2: run, expect FAIL** — `pnpm exec vitest run --project int tests/int/first-seen.test.ts tests/int/import.test.ts`.
- [ ] **Step 3: implement**.
- [ ] **Step 4: run, expect PASS**; `pnpm test:int` (i test di schema che elencano le tabelle si aggiornano).
- [ ] **Step 5: commit** `feat(searches): giorno in cui ogni carta compare`.

### Task 2: Le ricerche salvate nel database

**Files:** `src/lib/server/db/tables.ts` (+ `pnpm db:generate --name saved_searches`), create `src/lib/server/searches/repo.ts`, `src/lib/searches/limits.ts`; `src/lib/server/auth/users.ts` (`exportUser`); tests `tests/int/searches-repo.test.ts`, `tests/int/account.test.ts`.

**Interfaces — Produces:**
- Tabella `saved_searches`: `id serial` PK; `user_id uuid` FK `users` `ON DELETE CASCADE`; `name text` (1–60); `query text` (1–1000); `alert boolean DEFAULT false`; `checked_through date NOT NULL` (le carte comparse fino a questo giorno sono già state guardate; alla creazione: oggi); `new_count integer DEFAULT 0`; `new_cards jsonb DEFAULT '[]'` (al più 20 `{ oracleId, name, set, cn, lang }`); `new_at timestamptz NULL` (l'ultima volta che ne ha trovate: la parte E lo legge); `created_at`, `updated_at`. Indice `(user_id)`.
- `SEARCH_LIMITS = { perUser: 20, nameLength: 60, queryLength: 1000, newCards: 20 }` in `src/lib/searches/limits.ts`.
- `saveSearch(db, userId, { name, query }, today: string): Promise<{ result: 'ok'; id: number } | { result: 'limit' }>` (limite contato con `FOR UPDATE` sull'utente, come `createDeck`).
- `listSearches(db, userId): Promise<SavedSearchRow[]>` (prima le più recenti); `renameSearch`, `setSearchAlert(…, alert: boolean)`, `markSearchSeen` (azzera `new_count`, `new_cards`), `deleteSearch` — tutte `(db, userId, id, …) → Promise<boolean>`, filtrate per proprietario.
- `exportUser` aggiunge `savedSearches: [{ name, query, alert, createdAt }]`.

- [ ] **Step 1: failing tests** — salvataggio e lettura; la 21ª → `limit`; rinomina, avviso, «visto» e cancellazione di una ricerca di un altro → false e niente cambia; `markSearchSeen` azzera conteggio ed elenco; cancellare l'utente cancella le ricerche; `exportUser(...).savedSearches` contiene la ricerca.
- [ ] **Step 2: run, expect FAIL** — `pnpm exec vitest run --project int tests/int/searches-repo.test.ts tests/int/account.test.ts`.
- [ ] **Step 3: implement**.
- [ ] **Step 4: run, expect PASS**.
- [ ] **Step 5: commit** `feat(searches): tabella e repository delle ricerche salvate`.

### Task 3: L'indice delle sole carte nuove

**Files:** `src/lib/server/index/build.ts` (`loadIndex` con un filtro), create `src/lib/server/searches/new-cards.ts`; tests `tests/int/index.test.ts`, `tests/unit/searches/new-cards.test.ts`.

**Interfaces — Produces:**
- `loadIndex(db, opts?: { oracleIds?: string[] })`: con `oracleIds` legge solo quegli oracle e le loro stampe (prezzi come sempre); senza, come oggi.
- `newCardsFor(index: SearchIndex, query: string): { count: number; cards: NewCard[] } | null` con `NewCard = { oracleId; name; set; cn; lang }`: esegue `search(index, query, { page, cache: false })` su tutte le pagine; una voce per oracle (anche con `unique:prints`), in ordine di nome; `cards` al più `SEARCH_LIMITS.newCards`; `null` se la ricerca è vuota o dà errore.

- [ ] **Step 1: failing tests** — int: `loadIndex(db, { oracleIds: [due id] })` ha esattamente quelle due carte, con le loro stampe. Unit (indice di `tests/unit/search/mini-index.ts`): `newCardsFor(index, 't:dragon')` contiene solo draghi, una voce per carta anche con `unique:prints`; più di 20 risultati → `count` vero e `cards.length === 20`; `''` e `'t:('` → `null`.
- [ ] **Step 2: run, expect FAIL** — `pnpm exec vitest run --project int tests/int/index.test.ts` e `pnpm exec vitest run --project unit tests/unit/searches/`.
- [ ] **Step 3: implement**.
- [ ] **Step 4: run, expect PASS**.
- [ ] **Step 5: commit** `feat(searches): indice delle carte nuove e ricerca su quelle`.

### Task 4: Il controllo di ogni notte

**Files:** create `src/lib/server/searches/check.ts`; modify `src/lib/server/prices/run-prices.ts`; `deploy/Dockerfile` se il job importa file fuori dalle cartelle già copiate (`src/lib/searches`); tests `tests/int/searches-check.test.ts`, `tests/int/run-prices.test.ts`.

**Interfaces — Consumes:** Task 1–3. **Produces:** `checkSavedSearches(db, sql, today: string, now?: Date): Promise<{ newOracles: number; searches: number; found: number }>`; `PricesDeps.savedSearches?` iniettabile, chiamato in `runPrices` dopo il controllo della lista dei desideri **qualunque sia l'esito delle fonti dei prezzi** (le carte nuove vengono dall'import); un errore si scrive nel log (`Saved searches check failed: …`).

Per ogni ricerca con l'avviso: le carte nuove sono gli oracle con `first_seen` in `(checked_through, today]`. Se non ce ne sono per nessuna ricerca, nessun indice si costruisce. Altrimenti un solo `loadIndex(db, { oracleIds })` con tutte, poi `newCardsFor` ricerca per ricerca (solo gli oracle del suo intervallo). Le carte trovate si **aggiungono** a quelle già segnate (`new_count` somma, `new_cards` senza doppioni, al più 20), `new_at = now`. Poi `checked_through = today` per tutte le ricerche con l'avviso. Le ricerche senza avviso non si guardano e il loro `checked_through` resta: accendere l'avviso non segnala le carte comparse quando era spento *(nostra scelta)* — l'azione «avviso sì» porta `checked_through` a oggi (Task 6).

- [ ] **Step 1: failing tests** — sul seed, con `oracle_first_seen` costruita nel test: un oracle drago con `first_seen = today` e una ricerca `t:dragon` con l'avviso e `checked_through` = ieri → `found: 1`, `new_count 1`, `new_cards` con nome, sigla e numero, `new_at` scritto; una ricerca uguale **senza** avviso non cambia. Una ristampa (oracle con `first_seen` NULL) → niente. Rilancio lo stesso giorno → `new_count` resta 1. Notte saltata: `checked_through` di due giorni fa, carta comparsa ieri → trovata. Una ricerca con `query = 't:('` → saltata, le altre controllate. Nessuna carta nuova → nessun `loadIndex` (contato con una dipendenza iniettata o con lo spy di `vi.spyOn`). `run-prices.test.ts`: `deps.savedSearches` chiamato anche con CardTrader fallito; se lancia, il job riesce lo stesso.
- [ ] **Step 2: run, expect FAIL** — `pnpm exec vitest run --project int tests/int/searches-check.test.ts tests/int/run-prices.test.ts`.
- [ ] **Step 3: implement**.
- [ ] **Step 4: run, expect PASS**; `pnpm exec vitest run --project unit tests/unit/deploy/image-files.test.ts`.
- [ ] **Step 5: commit** `feat(searches): carte nuove delle ricerche salvate, ogni notte`.

### Task 5: «Salva ricerca» nella pagina dei risultati

**Files:** `src/routes/search/+page.server.ts` (azione `save`), `src/routes/search/+page.svelte`, create `src/lib/ui/SaveSearch.svelte`; `messages/*.json`; tests `tests/int/search-save.test.ts`, `tests/int/permissions.test.ts` (aggiungere `search` ai `DIRS` se serve e la riga dell'azione).

**Interfaces — Consumes:** `saveSearch` (Task 2). **Produces:** azione `save` su `/search` con i campi `q` e `name`: `requireUser`; `q` vuoto o con un errore di sintassi → `fail(400, { save: 'invalid' })`; nome oltre 60 caratteri → `fail(400, { save: 'name' })`; nome vuoto → i primi 60 caratteri di `q`; limite → `fail(422, { save: 'limit' })`; altrimenti `{ save: 'ok', id }`.

Il riquadro (solo con un account e risultati senza errori, sotto i risultati e prima della paginazione): un `<details>` «Salva ricerca» con il campo «Nome» (`maxlength=60`, segnaposto = la ricerca) e il pulsante «Salva»; il `q` viaggia nascosto, quello dell'URL. Dopo: «Ricerca salvata. La trovi nell'account e in home.» con il link all'account.

- [ ] **Step 1: failing tests** — salvataggio con `q='t:dragon c:r'`, `name='Draghi rossi'` → riga con quella `query`; dalla pagina di una frase (`?q=t:dragon&ai=draghi rossi`) la `query` è `t:dragon`; nome vuoto → nome = la ricerca; nome di 61 caratteri → 400; `q='t:('` → 400; la 21ª → 422; senza account → login. Permessi: la riga `search/+page.server.ts actions.save` (anonimo → login; ognuno salva solo per sé).
- [ ] **Step 2: run, expect FAIL** — `pnpm exec vitest run --project int tests/int/search-save.test.ts tests/int/permissions.test.ts`.
- [ ] **Step 3: implement** — azione, componente, testi (`saved_*`).
- [ ] **Step 4: run, expect PASS**; `pnpm check`.
- [ ] **Step 5: commit** `feat(searches): «Salva ricerca» nella pagina dei risultati`.

### Task 6: Le ricerche nell'account e in home

**Files:** `src/routes/account/+page.server.ts` (`load` con le ricerche; azioni `searchRename`, `searchAlert`, `searchSeen`, `searchDelete`), `src/routes/account/+page.svelte`, create `src/lib/ui/SavedSearches.svelte`; `src/lib/server/pages/home.ts` (`homeShortcuts` aggiunge `searches`), `src/routes/+page.svelte`; `messages/*.json` (anche `privacy_account`, `privacy_intro_accounts`, `privacy_description_accounts`, `account_delete_help`: nominano le ricerche salvate); tests `tests/int/account-searches.test.ts`, `tests/int/home.test.ts`, `tests/int/permissions.test.ts`, `tests/unit/wishlist/privacy-copy.test.ts` (aggiungere le ricerche).

**Interfaces — Consumes:** Task 2. **Produces:** `load` dell'account → `searches: Array<{ id, name, query, alert, newCount, newCards, newAt, href }>` (`href` = `/search?q=…` localizzato); `homeShortcuts(...).searches: Array<{ id, name, href, newCount }>` (al più 20, le più recenti). L'azione `searchAlert` con `alert=on` porta anche `checked_through` a oggi.

Nell'account, una sezione «Ricerche salvate» prima di «I tuoi dati»: per ogni ricerca il nome (link ai risultati), la sintassi in piccolo, un interruttore «Avvisami delle carte nuove» (`aria-pressed`, un `form` con `use:enhance`), «Rinomina» (un `<details>` con il campo e «Salva»), «Elimina»; se ha carte nuove: «3 nuove carte per Draghi rossi» (singolare «1 nuova carta per …»), l'elenco dei nomi con i link alle pagine delle carte (fino a 20; «e altre {n}» se di più) e «Ho visto». Senza ricerche: «Nessuna ricerca salvata: usa «Salva ricerca» nella pagina dei risultati.» In home, sotto la barra di ricerca e solo con l'account: «Le tue ricerche» con i link, e accanto «{n} nuove» quando ce ne sono.

- [ ] **Step 1: failing tests** — `account-searches.test.ts`: `load` restituisce le ricerche con `href` e le carte nuove; `searchAlert` acceso porta `checked_through` a oggi; `searchRename` con 61 caratteri → 400; `searchSeen` azzera; `searchDelete` di un altro non cancella. `home.test.ts`: `shortcuts.searches` con la ricerca e `newCount`; senza utente niente. Permessi: le quattro azioni (`own`). Testo: la privacy e la cancellazione dell'account nominano le ricerche salvate (estendere `privacy-copy.test.ts` con `/ricerche salvate/i` e `/saved searches/i`).
- [ ] **Step 2: run, expect FAIL** — `pnpm exec vitest run --project int tests/int/account-searches.test.ts tests/int/home.test.ts tests/int/permissions.test.ts` e `pnpm exec vitest run --project unit tests/unit/wishlist/privacy-copy.test.ts`.
- [ ] **Step 3: implement**.
- [ ] **Step 4: run, expect PASS**; `pnpm check`.
- [ ] **Step 5: commit** `feat(searches): ricerche salvate nell'account e in home`.

### Task 7: Dal principio alla fine

**Files:** create `tests/e2e/searches.spec.ts`.

- [ ] **Step 1: e2e** (utente finto come `budget.spec.ts`): cerca `t:dragon`; «Salva ricerca», nome «Draghi», «Salva» → il messaggio con il link all'account; in home «Le tue ricerche» ha «Draghi» e porta ai risultati di `t:dragon`; nell'account «Avvisami delle carte nuove» → premuto, e dopo il ricaricamento ancora premuto; «Rinomina» in «Draghi rossi»; «Elimina» → «Nessuna ricerca salvata». Senza account il riquadro «Salva ricerca» non c'è.
- [ ] **Step 2: run** — `pnpm exec playwright test tests/e2e/searches.spec.ts`; correggere ciò che trova.
- [ ] **Step 3: verify** — `pnpm check`, `pnpm lint`, `pnpm test`, `pnpm test:int`, tutta la suite e2e; controllo a occhio di risultati, account e home a 1280 e 375 px (nessuno scorrimento orizzontale).
- [ ] **Step 4: commit** `test(searches): dal salvataggio all'account`.
