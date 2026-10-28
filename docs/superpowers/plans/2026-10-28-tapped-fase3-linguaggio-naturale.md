# Tapped fase 3 — Piano di implementazione

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** cercare carte scrivendo una frase in italiano o in inglese. Claude la traduce in una query della nostra
sintassi, il motore la esegue; la query resta visibile e modificabile.

**Architecture:** `POST /api/nl` riceve la frase, guarda la cache in Postgres, controlla limite per IP e tetto di spesa
giornaliero, poi chiama Claude una volta con un prompt di sistema generato dalla guida alla sintassi (in cache presso
Anthropic) e un output JSON a schema fisso. La query passa da `parse` + `compileQuery`; con un errore, un secondo
tentativo che riporta l'errore. Ogni traduzione finisce in un registro senza IP. Il browser, con `ok`, apre la pagina
risultati con la query e un riquadro di spiegazione; con gli altri stati mostra un toast.

**Tech Stack:** quello delle fasi 1–2, più `@anthropic-ai/sdk` (lato server). Nessun'altra dipendenza: lo schema
dell'output è JSON Schema scritto a mano (`output_config: { format: { type: 'json_schema', schema } }`).

**Spec:** `docs/superpowers/specs/2026-10-28-tapped-fase3-linguaggio-naturale-design.md`. Chi esegue legge sia questo
piano sia la specifica. Dove la specifica fissa un valore, vale la specifica.

## Global Constraints

- L'SDK Anthropic si usa **solo** in `src/lib/server/nl/`; mai nel browser. `ANTHROPIC_API_KEY` non compare in log,
  errori salvati o risposte.
- Mai più di **due** chiamate a Claude per frase. Nessun tool, nessun dato privato nel contesto.
- Il **registro non contiene IP** né altri dati del visitatore; l'IP vive solo nel limitatore in memoria.
- I test non chiamano mai Claude: client finto (`fetch` iniettato nell'SDK) o traduttore finto. L'eval (Task 12) è
  l'unica cosa che spende credito, e si lancia solo con l'approvazione del proprietario.
- Il modello di default resta **non deciso** fino al Task 12: fino ad allora `NL_MODEL` è obbligatoria per accendere la
  modalità.
- `src/lib/query/**` resta TypeScript puro.
- Testi dell'interfaccia solo da Paraglide, in italiano e inglese.

## Review Focus

1. **Costi:** cache prima di tutto, poi limite per IP, poi tetto giornaliero; nessun percorso chiama Claude senza
   passare dai tre controlli; il costo registrato corrisponde ai token reali. Test nei Task 1, 5, 6.
2. **Query sempre validate:** nessuna query generata arriva alla pagina risultati senza `parse` + `compileQuery` puliti.
   Test nel Task 5.
3. **Frasi impossibili:** `unsupported` non produce mai una query né una navigazione, solo il toast. Test nei Task 5, 11.
4. **Privacy:** nessun IP nel registro; frasi cancellate dopo 180 giorni. Test nel Task 6.
5. **Senza chiave:** nessun pulsante, `disabled` dall'API, nessun errore all'avvio. Test nei Task 6, 8.

---

## Mappa dei file

```
src/env.ts                              ANTHROPIC_API_KEY, NL_MODEL, NL_EFFORT, NL_RATE_LIMIT_PER_HOUR, NL_DAILY_BUDGET_USD
src/lib/server/db/tables.ts             nl_requests, nl_cache (+ migrazione generata 0006)
src/lib/server/nl/
  config.ts         lettura e default della configurazione; prezzi dei modelli e costo dai token
  normalize.ts      normalizzazione delle frasi (chiave di cache)
  prompt.ts         prompt di sistema generato dalla guida alla sintassi; versione (hash)
  examples.ts       esempi frase → query del prompt (diversi da quelli dell'eval)
  translator.ts     interfaccia Translator; implementazione Claude
  service.ts        cache, limiti, traduzione, validazione, secondo tentativo, registro
  retention.ts      pulizia del registro (180 giorni) e della cache scaduta
src/routes/api/nl/+server.ts            POST /api/nl
src/lib/ui/Toast.svelte, toast.svelte.ts
src/lib/ui/SearchModeToggle.svelte      interruttore Sintassi / Linguaggio naturale
src/lib/ui/NlBanner.svelte              riquadro frase + query + spiegazione nella pagina risultati
src/routes/+page.svelte, src/routes/search/+page.svelte, +page.server.ts, src/routes/privacy/+page.svelte
tests/fixtures/fake-translator.ts       traduttore finto (test ed e2e)
tests/nl/phrases.json, scripts/nl-eval.ts
deploy/docker-compose.prod.yml, deploy/.env.example, .env.example, docs/deploy.md, README.md
```

---

## Milestone A — Fondamenta

### Task 1: SDK, configurazione e costi

**Files:**
- Modify: `package.json` (`@anthropic-ai/sdk`), `src/env.ts`
- Create: `src/lib/server/nl/config.ts`
- Test: `tests/unit/nl/config.test.ts`

**Interfaces:**
- Produces:

```ts
export interface NlConfig { apiKey: string; model: string; effort: 'low' | 'medium' | 'high'; perHour: number; dailyBudgetUsd: number }
/** null = modalità spenta (manca la chiave o il modello). */
export function nlConfig(env: Record<string, string | undefined>, log?: (...args: unknown[]) => void): NlConfig | null;
export interface Usage { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null }
export function costUsd(model: string, usage: Usage): number;   // modello sconosciuto → errore
```

- Prezzi (per milione di token, dalla documentazione Anthropic del 2026-10): Opus 5.5 4 $ / 20 $ (cache in lettura
  0,20 $), Sonnet 5.5 2 $ / 10 $ (0,20 $), Haiku 5.5 0,10 $ / 0,50 $. La scrittura in cache costa 1,25 volte l'input.
  Verificare la lettura in cache di Haiku 5.5 sulla pagina prezzi prima di fissarla; tabella in un solo posto.
- Default: `NL_EFFORT=low`, `NL_RATE_LIMIT_PER_HOUR=10`, `NL_DAILY_BUDGET_USD=1`. Valori non validi → default, con un
  avviso nel log all'avvio.

- [x] **Step 1:** `pnpm add @anthropic-ai/sdk`.
- [x] **Step 2:** test che falliscono: senza chiave o senza modello → `null`; default e valori non validi; `costUsd` con
  token in cache e senza, per i tre modelli; modello sconosciuto → errore.
- [x] **Step 3:** implementa. `pnpm test nl/config`. Atteso: PASS.
- [x] **Step 4:** commit `feat(nl): configurazione e costi della ricerca in linguaggio naturale`.

> **Fatto.** `@anthropic-ai/sdk` 1.3.0. Un `NL_MODEL` senza prezzo noto lascia la modalità spenta con un errore nel log
> (non un'eccezione all'avvio). Lettura in cache di Haiku 5.5: 0,1 volte l'input (0,01 $/MTok). Per gli e2e (Task 11) il
> traduttore finto userà un modello vero della tabella (`claude-haiku-5-5`) con zero token, invece di `NL_MODEL=fake`.

### Task 2: Tabelle `nl_requests` e `nl_cache`

**Files:**
- Modify: `src/lib/server/db/tables.ts`; migrazione generata con `pnpm db:generate --name=nl`
- Test: `tests/int/nl-schema.test.ts`

- Colonne esattamente come la specifica §5.1–5.2. Indici: `nl_requests(created_at)` (spesa del giorno, pulizia),
  `nl_cache` PK `(normalized_text, locale, model, prompt_version)`.

- [x] **Step 1:** test d'integrazione che falliscono: colonne, PK, indici.
- [x] **Step 2:** schema e migrazione. `pnpm test:int nl-schema`. Atteso: PASS.
- [x] **Step 3:** commit `feat(db): registro e cache della ricerca in linguaggio naturale`.

> **Fatto.** Migrazione `0006_nl.sql` generata da drizzle-kit; il tipo `NlStatus` sta in `tables.ts`.

---

## Milestone B — Traduzione

### Task 3: Normalizzazione e prompt di sistema

**Files:**
- Create: `src/lib/server/nl/normalize.ts`, `src/lib/server/nl/prompt.ts`, `src/lib/server/nl/examples.ts`
- Test: `tests/unit/nl/prompt.test.ts`

**Interfaces:**
- Produces:

```ts
export function normalizePhrase(text: string): string;   // trim, spazi singoli, minuscole, apostrofi e virgolette tipografici → ASCII
export interface SystemPrompt { text: string; version: string /* sha256 dei primi 12 caratteri esadecimali */ }
export function buildSystemPrompt(): SystemPrompt;      // deterministico
```

- Il prompt (in inglese) contiene, in quest'ordine: ruolo e regole (specifica §4), formato della risposta, la guida
  generata da `SYNTAX_OPERATORS` e `SYNTAX_RULES` con i testi inglesi (le funzioni dei messaggi Paraglide accettano la
  lingua: `m.syntax_op_type({}, { locale: 'en' })`), l'elenco di `knownKeys()`, i valori ammessi (formati, rarità,
  `is:`, `order:`, `unique:`), gli esempi di `examples.ts` (una trentina, metà in italiano).
- Gli esempi del prompt non devono comparire nel set dell'eval (Task 12): un test lo controlla quando il set esiste.

- [x] **Step 1:** test che falliscono: `normalizePhrase` (casi tipografici, spazi, maiuscole); il prompt contiene ogni
  chiave di `knownKeys()` e ogni `example` della guida; due chiamate danno lo stesso testo e la stessa versione; ogni
  query degli esempi passa `parse` + `compileQuery` senza errori né avvisi.
- [x] **Step 2:** implementa. `pnpm test nl/prompt`. Atteso: PASS.
- [x] **Step 3:** commit `feat(nl): prompt di sistema generato dalla guida alla sintassi`.

> **Fatto.** Prompt di circa 8.500 caratteri (2–3 mila token), 30 esempi (3 impossibili). I valori ammessi vengono da
> `KEY_VALUES`, ora esportato da `src/lib/ui/suggest.ts` (gli stessi dell'autocompletamento), raggruppati per chiavi
> sinonime. Corretto il testo di `order` nella guida, che non citava `cm` e `ct`. Il prompt potrebbe essere sotto la
> soglia minima di caching di qualche modello: lo dirà `cache_read_input_tokens` nell'eval.

### Task 4: Traduttore Claude

**Files:**
- Create: `src/lib/server/nl/translator.ts`, `tests/fixtures/fake-translator.ts`
- Test: `tests/unit/nl/translator.test.ts`

**Interfaces:**
- Produces:

```ts
export type TranslationStatus = 'ok' | 'unsupported';
export interface Translation { status: TranslationStatus; query: string; explanation: string }
export interface TranslatorCall { translation: Translation | null /* null = rifiuto o risposta non valida */; usage: Usage; model: string; latencyMs: number }
export interface Translator {
	/** `previous`: tentativo precedente e errore del parser, per il secondo tentativo. */
	translate(text: string, locale: 'it' | 'en', previous?: { query: string; error: string }): Promise<TranslatorCall>;
}
export function createClaudeTranslator(config: NlConfig, opts?: { fetch?: typeof fetch; timeoutMs?: number }): Translator;
```

- Richiesta (TypeScript SDK, `new Anthropic({ apiKey, fetch, timeout: 20_000, maxRetries: 1 })`):
  - `model: config.model`, `max_tokens: 1024`, `output_config: { effort, format: { type: 'json_schema', schema } }`;
  - `system: [{ type: 'text', text: prompt.text, cache_control: { type: 'ephemeral' } }]`;
  - `messages`: un messaggio utente con la lingua dell'interfaccia e la frase; nel secondo tentativo, la risposta
    precedente come messaggio `assistant` e un messaggio utente con l'errore del parser;
  - con Opus 5.5 o Sonnet 5.5: `client.beta.messages.create` con `betas: ['server-side-fallback-2026-07-01']` e
    `fallbacks: 'default'` (specifica §4); con Haiku 5.5 la chiamata normale.
- Lo schema: `{ status: enum ok|unsupported, query: string, explanation: string }`, tutti obbligatori,
  `additionalProperties: false`.
- `stop_reason === 'refusal'` o JSON non conforme → `translation: null`. Errori di rete e HTTP dell'SDK risalgono come
  eccezioni (il servizio li trasforma in `error`); l'errore non contiene mai la chiave.
- Il traduttore finto risponde da una tabella frase → traduzione e conta le chiamate.

- [x] **Step 1:** test con `fetch` finto che falliscono: corpo della richiesta (modello, effort, schema, system con
  `cache_control`, fallback solo per Opus/Sonnet); risposta valida → `Translation` e `usage`; `unsupported`; rifiuto;
  JSON non conforme; secondo tentativo con i messaggi giusti; HTTP 500 → eccezione senza chiave nel messaggio.
- [x] **Step 2:** implementa. Se un nome dell'SDK non corrisponde, segui l'errore del compilatore (documentazione SDK in
  `claude-api`). `pnpm test nl/translator`. Atteso: PASS.
- [x] **Step 3:** commit `feat(nl): traduttore con Claude, output strutturato e prompt in cache`.

> **Fatto, con una differenza.** Il secondo tentativo è una **nuova richiesta di un solo turno** che riporta la query
> rifiutata e l'errore del parser, non la continuazione della conversazione: rimandare una risposta dell'assistente senza
> i suoi blocchi di ragionamento è una modifica della cronologia, che su questi modelli può dare 400. Il prompt di sistema
> resta in cache comunque. Tutte le chiamate passano da `client.beta.messages.create` (con `fallbacks: 'default'` solo
> per Opus e Sonnet). L'SDK 1.x manda la chiave come `Authorization: Bearer`.

### Task 5: Servizio: cache, limiti, validazione, registro

**Files:**
- Create: `src/lib/server/nl/service.ts`
- Test: `tests/int/nl-service.test.ts`

**Interfaces:**
- Produces:

```ts
export type NlStatus = 'ok' | 'unsupported' | 'invalid' | 'limited' | 'budget' | 'disabled' | 'error';
export interface NlResult { status: NlStatus; query?: string; explanation?: string; error?: string; cached?: boolean; retryAfterS?: number }
export function createNlService(deps: {
	db: Db; config: NlConfig | null; translator: Translator | null; limiter: RateLimiter;
	index: () => SearchIndex | null; now?: () => Date;
}): { translate(text: string, locale: 'it' | 'en', ip: string): Promise<NlResult>; explanationFor(text: string, locale: 'it' | 'en'): Promise<{ query: string; explanation: string } | null> };
```

- Ordine (specifica §3): config → cache (7 giorni) → limite per IP → tetto giornaliero (somma `cost_usd` da 00:00 UTC)
  → traduzione → `parse` + `compileQuery` (errori **e** avvisi contano come invalidi) → secondo tentativo → cache (solo
  `ok`/`unsupported`) → registro (anche per le risposte dalla cache, con costo 0) con `result_count` dalla ricerca
  sull'indice corrente.
- Testo vuoto o oltre 300 caratteri: errore di validazione gestito dalla route (Task 6), non qui.

- [x] **Step 1:** test d'integrazione con traduttore finto che falliscono: `ok` con registro e cache; seconda chiamata
  dalla cache senza chiamare il traduttore; `unsupported` senza query; query non valida → secondo tentativo → `ok`;
  due volte non valida → `invalid`; limite per IP (l'11ª in un'ora → `limited` con `retryAfterS`); tetto giornaliero
  dal registro (righe di ieri non contano) → `budget`; config `null` → `disabled` senza toccare il database;
  eccezione del traduttore → `error` registrato; il registro non ha nessuna colonna con l'IP.
- [x] **Step 2:** implementa. `pnpm test:int nl-service`. Atteso: PASS.
- [x] **Step 3:** commit `feat(nl): servizio con cache, limiti, validazione e registro`.

> **Fatto.** Si registrano solo le traduzioni (anche dalla cache, con costo 0): `limited`, `budget` e `disabled` non
> scrivono nel registro. Al secondo tentativo Claude riceve codice, messaggio e parametri dell'errore del parser (i
> messaggi sono in italiano). `queryProblem` è esportata: la usa anche l'eval.

### Task 6: `POST /api/nl` e pulizia

**Files:**
- Create: `src/routes/api/nl/+server.ts`, `src/lib/server/nl/retention.ts`
- Modify: `src/lib/server/prices/run-prices.ts` (chiama la pulizia dopo la compattazione dei prezzi)
- Test: `tests/int/api.test.ts`, `tests/int/nl-service.test.ts`

- La route valida il corpo, ricava l'IP come il rate limit generale (`getClientAddress`), chiama il servizio e
  traduce lo stato in HTTP (specifica §3.1). Il servizio è un singleton creato al primo uso con `nlConfig(env)`.
- `purgeNl(sql, now)`: cancella `nl_requests` più vecchie di 180 giorni e `nl_cache` più vecchia di 7 giorni.

- [x] **Step 1:** test che falliscono: corpo non valido → 400; ogni stato → codice HTTP e corpo giusti; `Retry-After`
  con `limited`; pulizia ai confini dei 180 e dei 7 giorni.
- [x] **Step 2:** implementa. `pnpm test:int api nl-service`. Atteso: PASS.
- [x] **Step 3:** commit `feat(api): POST /api/nl e pulizia del registro`.

> **Fatto.** `nlApi` sta in `src/lib/server/api/handlers.ts` come gli altri handler (test unitari, non tocca il
> database); il servizio della app si crea in `src/lib/server/nl/instance.ts` (`nlService()`, `nlEnabled()`). Il limite
> per IP della modalità ha una finestra di un'ora: gli IP restano in memoria fino a un'ora (pulizia ogni 10 minuti), da
> dire nella pagina privacy (Task 10). Verificato sul dev server: senza chiave `404 {"status":"disabled"}`.

---

## Milestone C — Interfaccia

### Task 7: Toast

**Files:**
- Create: `src/lib/ui/Toast.svelte`, `src/lib/ui/toast.svelte.ts`
- Modify: `src/routes/+layout.svelte`, `messages/*.json`
- Test: `tests/unit/ui/toast.test.ts`

**Interfaces:**
- Produces: `export const toasts: { show(message: string, opts?: { kind?: 'info' | 'error'; timeoutMs?: number }): void; dismiss(id: number): void; readonly items: ... }`

- Un toast alla volta in vista (i successivi in coda), `role="status"` (errori: `role="alert"`), pulsante di chiusura,
  Esc lo chiude, sparisce dopo 8 s; non ruba il focus. In basso al centro su telefono, in basso a destra da tablet.

- [x] **Step 1:** test della coda e della scadenza (timer finti).
- [x] **Step 2:** implementa; controllo visivo nel browser a 375 e 1280 px.
- [x] **Step 3:** commit `feat(ui): toast per gli avvisi`.

> **Fatto.** `ToastStore` segue lo schema di `AccentStore`: classe con `$state`, fornita dal layout via contesto
> (`provideToasts` / `useToasts`), un'istanza per richiesta. Un messaggio già in vista o in coda non si ripete. Il
> controllo visivo si fa nel Task 8, il primo che fa comparire un toast.

### Task 8: Interruttore e invio della frase

**Files:**
- Create: `src/lib/ui/SearchModeToggle.svelte`
- Modify: `src/lib/ui/SearchBar.svelte` (modalità: niente evidenziazione e suggerimenti, segnaposto diverso),
  `src/routes/+page.svelte`, `src/routes/search/+page.svelte`, `src/routes/+layout.server.ts` (o il loader esistente:
  passa `nlEnabled` alle pagine), `messages/*.json`

- `nlEnabled` arriva dal server (config non `null`): senza, l'interruttore non c'è.
- In modalità linguaggio naturale, l'invio fa `POST /api/nl`; durante l'attesa la barra mostra "Traduco la frase…" con
  "Annulla" (`AbortController`). Con `ok` → `goto('/search?q=…&ai=…')`; con gli altri stati → toast (specifica §3,
  punto 5). La modalità si ricorda in `localStorage` (`tapped.searchMode`).

- [x] **Step 1:** implementa; verifica nel browser con il traduttore finto (variabile solo di sviluppo, Task 11).
- [x] **Step 2:** `pnpm check && pnpm test`. Atteso: PASS.
- [x] **Step 3:** commit `feat(ui): modalità linguaggio naturale nella barra di ricerca`.

> **Fatto.** La logica di invio sta in `NlSearch` (`src/lib/ui/nl-search.svelte.ts`), usata da home e risultati;
> `SearchBar` ha `natural`, `busy` e `oncancel`; `nlEnabled` arriva da `src/routes/+layout.server.ts`. In modalità
> naturale pallini e pannello filtri sono nascosti (scrivono sintassi) e, dopo una traduzione, la barra mostra la frase
> (`ai`) invece della query. Verificato nel browser con Claude Haiku vero: "draghi rossi volanti con forza almeno 5" →
> `t:dragon c:r k:flying pow>=5` (60 risultati); "quali sono le carte più forti di sempre?" → toast, nessuna navigazione,
> Esc lo chiude. Il controllo grafico del toast a 375 e 1280 px è stato fatto nel Task 11.

### Task 9: Riquadro nella pagina risultati

**Files:**
- Create: `src/lib/ui/NlBanner.svelte`
- Modify: `src/routes/search/+page.server.ts`, `src/routes/search/+page.svelte`, `messages/*.json`
- Test: `tests/int/routes.test.ts`

- Con `ai=` il loader chiama `explanationFor(ai, locale)`; il riquadro mostra frase, query (pulsante "Modifica la
  ricerca" che passa alla modalità sintassi con la query nella barra) e spiegazione; senza cache, solo frase e query.
  Il parametro `ai` non cambia la ricerca: decide tutto `q`.

- [x] **Step 1:** test che falliscono sul loader (con e senza cache, `ai` assente).
- [x] **Step 2:** implementa. `pnpm test:int routes`. Atteso: PASS.
- [x] **Step 3:** commit `feat(ui): riquadro della frase tradotta nei risultati`.

> **Fatto.** La logica del loader è `nlBanner` (`src/lib/server/pages/nl-banner.ts`, test unitari con un servizio
> finto): la spiegazione compare solo se la query dell'URL è ancora quella tradotta. Una nuova ricerca con la sintassi
> toglie `ai` dall'URL (e il riquadro); paginazione e cambio vista lo conservano. Verificato nel browser con Claude vero.

### Task 10: Privacy

**Files:**
- Modify: `src/routes/privacy/+page.svelte`, `messages/*.json`

- Sezione "Ricerca in linguaggio naturale" come specifica §9, con link all'informativa di Anthropic
  (`https://www.anthropic.com/legal/privacy`).

- [x] **Step 1:** implementa; controllo nel browser in italiano e inglese.
- [x] **Step 2:** commit `docs(privacy): ricerca in linguaggio naturale`.

> **Fatto.** La sezione compare solo con la modalità accesa (`nlEnabled` dal layout) e dice anche che, per il limite
> della modalità, l'IP resta in memoria fino a un'ora. Durante il task il dev server è finito senza memoria per più
> ricariche ravvicinate: corretto a parte (`fix(index): un caricamento dell'indice alla volta`).

### Task 11: End-to-end

**Files:**
- Modify: `tests/e2e/global-setup.ts` (avvia il server con `TAPPED_FAKE_TRANSLATOR=1` e `NL_MODEL=fake`),
  `src/lib/server/nl/service.ts` (usa `tests/fixtures/fake-translator.ts` solo con quella variabile), `tests/e2e/search.spec.ts`

- Il traduttore finto si attiva **solo** con `TAPPED_FAKE_TRANSLATOR=1`; in produzione la variabile non esiste
  (`deploy/` non la passa) e un test unitario verifica che senza variabile non venga mai scelto.

- [x] **Step 1:** test: l'interruttore c'è; frase → pagina risultati con riquadro e query; frase impossibile → toast,
  nessuna navigazione; "Modifica la ricerca" porta la query nella barra in modalità sintassi.
- [x] **Step 2:** `pnpm test:e2e`. Atteso: PASS.
- [x] **Step 3:** commit `test(e2e): ricerca in linguaggio naturale`.

> **Fatto.** Il traduttore finto è passato in `src/lib/server/nl/fake-translator.ts` (il server degli e2e lo usa;
> `tests/fixtures/fake-translator.ts` lo riesporta) e la scelta sta in `translator-choice.ts`, con un test che il finto
> si attiva solo con `TAPPED_FAKE_TRANSLATOR=1`. Il setup degli e2e passa una chiave finta esplicita, così una chiave
> vera nell'ambiente della shell non viene mai usata. 18 e2e verdi. Controllo grafico del toast fatto (375 e 1280 px).

---

## Milestone D — Eval e lancio

### Task 12: Eval e scelta del modello

Richiede `ANTHROPIC_API_KEY` nel `.env` locale e il database con i dati completi. **Ogni giro spende credito: prima di
lanciarlo, mostra al proprietario modello, numero di frasi e costo stimato e aspetta il suo ok.**

**Files:**
- Create: `tests/nl/phrases.json`, `scripts/nl-eval.ts`; script pnpm `nl:eval`
- Modify: `.gitignore` (`tests/nl/results/`)

- Set: circa 100 frasi (metà italiano, metà inglese) con query di riferimento e categoria (specifica §7). Ogni query di
  riferimento passa `parse` + `compileQuery` e trova almeno una carta (le impossibili: `unsupported`). Nessuna frase
  uguale agli esempi del prompt (test del Task 3).
- `scripts/nl-eval.ts --model <id> [--effort low] [--limit N]`: carica l'indice dal database locale, traduce ogni frase
  con il traduttore vero (con il secondo tentativo, come il servizio, ma senza cache né limiti), esegue entrambe le
  query, confronta gli insiemi di carte; stampa precisione per categoria, latenza p50/p95, costo totale e per frase;
  salva i dettagli in `tests/nl/results/<data>-<modello>.json`.

- [x] **Step 1:** scrivi il set e lo script; un test unitario valida il set (query di riferimento valide e non vuote).
- [x] **Step 2:** giro con **Haiku 5.5** (stima: pochi centesimi), dopo l'ok del proprietario.
- [x] **Step 3:** se Haiku resta sotto il 90% (specifica §7), migliora il prompt guardando gli errori e ripeti; poi,
  sempre dopo un ok, Sonnet 5.5 ed eventualmente Opus 5.5.
- [x] **Step 4:** annota qui i risultati (precisione per categoria, latenza, costo) e fissa il default di `NL_MODEL`
  ed `NL_EFFORT` nel codice e in `.env.example`.
- [x] **Step 5:** commit `test(nl): eval della traduzione e scelta del modello`.

> **Fatto, 2026-10-28.** Set di 98 frasi (52 it, 46 en; 86 traducibili, 12 impossibili); `pnpm nl:eval --check`
> verifica gratis che ogni query di riferimento trovi carte sull'indice reale (86/86).
>
> | Giro | Prompt | Traducibili | Impossibili | Latenza p50 / p95 | Costo |
> |---|---|---|---|---|---|
> | Haiku 5.5, effort low | `0dc2f0d57dd8` | 73/86 (84,9%) | 12/12 | 1,28 / 2,12 s | 0,0075 $ |
> | Haiku 5.5, effort low | `bc0efb3a933c` | **79/86 (91,9%)** | **12/12** | 1,35 / 2,48 s | 0,0080 $ |
>
> Tra i due giri il prompt ha ricevuto regole generali sulla sintassi, ricavate dagli errori del primo (tipi di
> creatura con `t:`, "o" tra colori, identità per i comandanti, testo oracle più breve, `t:token`, negazione solo se
> richiesta, nomi di carta esatti con `!"…"`); nessuna frase dell'eval è entrata negli esempi. Errori rimasti:
> formulazioni oracle più strette o larghe del riferimento (4, fino a Jaccard 0,97), "contromagia" letta come effetto,
> "mono-blue" come `c:u`, "gains flying". Prompt in cache su 97 frasi su 98; costo per frase circa 0,00008 $.
>
> **Scelta:** Claude Haiku 5.5, effort `low` (il più economico sopra il 90%): è il default di `NL_MODEL`, quindi basta
> `ANTHROPIC_API_KEY` per accendere la modalità. Sonnet e Opus non sono stati provati: non serviva. Avvertenza: le
> regole del secondo prompt nascono dagli errori di questo set, quindi il 91,9% potrebbe essere un po' ottimista; il
> registro (`result_count`, frasi `invalid`) dirà come va con le frasi vere.

### Task 13: Deploy e documentazione

**Files:**
- Modify: `deploy/docker-compose.prod.yml` (variabili all'`app`), `deploy/.env.example`, `.env.example`,
  `docs/deploy.md`, `README.md`

- `docs/deploy.md`: chiave API dedicata a Tapped, tetto di spesa sull'account Anthropic dalla console, come cambiare
  modello o limiti, come leggere la spesa dal registro (`SELECT date_trunc('day', created_at), sum(cost_usd) FROM
  nl_requests GROUP BY 1 ORDER BY 1 DESC`).
- README: `pnpm nl:eval` (e che costa).

- [x] **Step 1:** aggiorna i file; `docker compose -f deploy/docker-compose.prod.yml config` (con un `IMAGE_TAG` di
  prova) non dà errori.
- [x] **Step 2:** `pnpm check && pnpm lint && pnpm test && pnpm test:int && pnpm test:e2e`. Atteso: tutto PASS.
- [x] **Step 3:** commit `chore(deploy): ricerca in linguaggio naturale`.

> **Fatto, 2026-10-28. Fase 3 completa.** Verifica finale: 618 unit, 137 integrazione, 18 e2e, `check` e `lint`
> puliti. Un primo giro dei test d'integrazione è andato in timeout con la macchina a carico 28 (un dev server
> incastrato al 100% di CPU): fermato quello, 137/137.

---

## Copertura della specifica

| Specifica | Task |
|---|---|
| §3 flusso | 5, 6, 8, 9 |
| §3.1 API | 6 |
| §4 chiamata a Claude | 3, 4 |
| §5 database | 2, 5, 6 |
| §6 limiti e costi | 1, 5 |
| §7 eval | 12 |
| §8 interfaccia | 7, 8, 9 |
| §9 privacy | 10 |
| §10 test | ogni task, 11 |
| §11 deploy | 13 |
