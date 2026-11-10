# Fase 10 parte H — Riconoscimento delle carte da foto: piano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** la pagina `/scan` riconosce le carte da foto, una dopo l'altra, ne mostra il prezzo e le aggiunge alla
collezione o a un deck. Il modello legge la foto, il nostro indice decide quale carta è. Una verifica di precisione
su circa 80 foto vere del proprietario viene **prima** della pagina e ne blocca l'uscita.

**Architecture:** il browser rimpicciolisce la foto (lato lungo 1.000 px, JPEG, senza metadati) e la manda a
`POST /api/me/scan`. Il server la fa leggere a Claude (Haiku 5.5, risposta in JSON fisso: nome, sigla, numero, lingua,
foil) e poi sceglie la stampa nell'indice in memoria (`matchReading`): **riconosciuta**, **incerta** (fino a 3
proposte) o **non riconosciuta**. Budget giornaliero a parte, contatore per persona e registro senza foto stanno nel
database come per la fase 3. L'elenco della raffica vive nel browser (coda di 3 letture, `localStorage`); la conferma
manda tutte le righe insieme a `POST /api/me/scan/confirm`.

**Tech Stack:** SvelteKit, Svelte 5, `@anthropic-ai/sdk` (già presente, immagini base64), Drizzle +
`pnpm db:generate`, postgres.js, Paraglide, Vitest (unit; int con Docker), Playwright (con la fotocamera finta di
Chromium), `sharp` (nuova dipendenza **di sviluppo**, solo per il comando di verifica).

**Spec:** `docs/superpowers/specs/2026-11-05-tapped-fase10h-riconoscimento-foto-design.md` (tutta), più
`docs/superpowers/specs/2026-11-05-tapped-fase10-macro-aggiornamento-design.md` §10 (rilascio unico).

## Global Constraints

- Foto nel browser: lato lungo **1.000 px** (mai ingrandita), JPEG qualità 0,85, **senza EXIF né posizione** (la si ridisegna su un canvas). Va solo al **nostro** server; la chiave di Anthropic resta sul server.
- Modello predefinito **`claude-haiku-5-5`**, sforzo `low`; configurabile con `SCAN_MODEL` e `SCAN_EFFORT`, **solo tra i modelli con un prezzo noto** in `src/lib/server/nl/config.ts`. Il modello non riceve prezzi né dati del database.
- Il modello legge **nome, sigla del set, numero di collezione, lingua** e se la carta **sembra foil**, in JSON fisso con un campo per «non leggibile». Una risposta malformata o «non leggibile» dà una riga **non riconosciuta**, mai un errore della pagina.
- La stampa la sceglie **l'indice**; il modello non può inventare una carta. Al più **3 proposte** per una riga incerta, le più probabili prima (lingua letta, sigla letta anche parziale, stampe più recenti).
- **Regola della fase 4**: lingua senza stampa propria → la stampa con la stessa sigla e lo stesso numero (quella inglese), e la lingua letta si tiene a parte (`collection_items.lang`).
- Prezzo della riga: **trend Cardmarket** della stampa nella finitura della riga (`trendPrice` / `trendPriceFoil`, come `itemValue`).
- `SCAN_DAILY_BUDGET_USD` predefinito **1 $**: raggiunto, la scansione si ferma fino a **mezzanotte UTC** e la pagina lo dice. **300 foto al giorno per persona**. Senza `ANTHROPIC_API_KEY` la pagina dice che la scansione non è disponibile.
- Le foto **non si salvano**, né su disco né nel database né nei log. Il registro delle spese ha solo stato, modello, token, costo e tempi.
- Serve un account: senza, `/scan` spiega e porta al login. Link a `/scan` dal menu dell'utente e dalla pagina della collezione.
- Raffica: ogni scatto parte subito; **al massimo 3 letture insieme**, le altre in coda **in ordine**. L'ultima riga in alto.
- Doppioni: la stessa stampa e finitura scattata di nuovo **aumenta la quantità** della riga che c'è già.
- «Aggiungi alla collezione»: condizione **Near Mint**, modificabile riga per riga. «Aggiungi a un deck»: carte nel **main**, le copie della stessa carta si sommano, il **foil non passa** (la pagina lo dice); se la carta è già nel deck resta la sua stampa, altrimenti la **prima scansionata**; le regole del formato non bloccano. Casella **«Aggiungi anche alla collezione»**, attiva all'inizio.
- Righe in lettura, incerte o non riconosciute: si sistemano prima, oppure si escludono con un avviso.
- L'elenco resta salvato **nel browser** finché non si conferma o si svuota; le foto no.
- Ogni stato si dice anche a parole; lo stato di ogni nuova riga si annuncia ai lettori di schermo **senza interrompere** (`aria-live="polite"`).
- Soglie della verifica (blocca l'uscita): carte dal 2014 in poi, stampa esatta riconosciuta **≥ 90%**; tutte, carta giusta tra riconosciute e incerte **≥ 95%**; stampa sbagliata data per riconosciuta **≤ 2%**; tempo dallo scatto alla riga, mediana **≤ 3 secondi**. Sotto soglia la parte H non esce e si torna dal proprietario con i numeri.
- Le foto della raccolta stanno **fuori dal repository**. Testi in `messages/it.json` e `messages/en.json` (poi `pnpm paraglide`).

## Review Focus

1. Sigla e numero trovano una stampa, ma il nome letto è di un'altra carta (il modello ha letto male il numero): la riga **non** è riconosciuta come quella stampa; si passa al nome. Test nel Task 2.
2. La pagina si ricarica mentre tre foto sono in lettura: quelle righe non restano «in lettura» per sempre, diventano «foto non più disponibile» e non finiscono nella conferma. Test nel Task 7.
3. Tre letture insieme quando mancano una foto al limite di 300 (o al budget): passa una sola, le altre sono rifiutate senza chiamare Claude. Test nel Task 5.
4. Un file che non è un JPEG, troppo grande, minuscolo o rovinato: 400/413, mai un 500, mai una chiamata a Claude né una foto contata. Test nel Task 6.
5. Conferma verso un deck che ha già la carta nel main con un'altra stampa, o che supererebbe le copie per riga: la stampa del deck resta; oltre il limite non si salva niente (422). Test nel Task 6.

---

### Task 1: La lettura della foto

**Files:** create `src/lib/scan/limits.ts`, `src/lib/scan/types.ts`, `src/lib/server/scan/config.ts`, `src/lib/server/scan/prompt.ts`, `src/lib/server/scan/reader.ts`, `src/lib/server/scan/fake-reader.ts`, `src/lib/server/scan/reader-choice.ts`, `src/lib/server/scan/jpeg.ts`; modify `src/lib/server/nl/config.ts` (esporta `knownModel(model: string): boolean`); tests `tests/unit/scan/config.test.ts`, `tests/unit/scan/reader.test.ts`, `tests/unit/scan/jpeg.test.ts`.

**Interfaces — Produces:**
- `SCAN_LIMITS = { perUserDay: 300, concurrent: 3, photoBytes: 2_000_000, minSide: 200, longSide: 1000, jpegQuality: 0.85, candidates: 3, confirmRows: 500 } as const` (in `src/lib/scan/limits.ts`: lo usano browser e server).
- `type Reading = { name: string | null; set: string | null; number: string | null; lang: string | null; foil: boolean }` in `src/lib/scan/types.ts` (stringhe vuote → `null`; `set` e `lang` in minuscolo).
- `scanConfig(env, log?): ScanConfig | null` con `ScanConfig = { apiKey: string; model: string; effort: NlEffort; dailyBudgetUsd: number }`; variabili `ANTHROPIC_API_KEY`, `SCAN_MODEL` (predefinito `claude-haiku-5-5`), `SCAN_EFFORT` (`low`), `SCAN_DAILY_BUDGET_USD` (1). Senza chiave → `null`; modello senza prezzo → `null` e una riga di log; valori sbagliati → predefinito e log, come `nlConfig`.
- `buildScanPrompt(): { text: string; version: string }` — istruzione fissa in inglese: una sola carta di Magic; leggi nome come stampato (anche non inglese), sigla del set e numero dalla riga in basso a sinistra (il numero **prima** della barra, senza la barra né il totale), lingua come codice Scryfall (`en`, `it`, `de`, `fr`, `es`, `pt`, `ja`, `ko`, `ru`, `zhs`, `zht`), foil se la superficie ha riflessi iridescenti; lascia vuoto ciò che non leggi con sicurezza, **non indovinare**; `readable: false` se non c'è una carta di Magic leggibile. `version`: hash breve del testo (come `buildSystemPrompt`).
- Schema JSON della risposta: `{ readable: boolean, name: string, set: string, number: string, lang: string, foil: boolean }`, tutti obbligatori, `additionalProperties: false`.
- `parseReading(raw: string): Reading | null` — JSON non valido, campi mancanti o di tipo sbagliato, `readable: false`, oppure né nome né (sigla e numero) → `null`. `number` ripulito: solo la parte prima di `/`, spazi tolti.
- `interface ScanReader { read(photo: Uint8Array): Promise<ReaderCall> }`, `ReaderCall = { reading: Reading | null; usage: Usage; model: string; latencyMs: number }`. `createClaudeReader(config, opts?: { fetch?; timeoutMs? = 15_000; maxRetries? = 1 })`: un messaggio utente con il blocco immagine (`base64`, `image/jpeg`) e una riga di testo, `system` = il prompt, `max_tokens: 512`, `output_config: { effort, format: { type: 'json_schema', schema } }`; `stop_reason === 'refusal'` → `reading: null`.
- `jpegSize(bytes: Uint8Array): { width: number; height: number } | null` — inizia con `FF D8`, scorre i segmenti fino a un SOF (`C0`–`CF` tranne `C4`, `C8`, `CC`); qualsiasi cosa rovinata → `null`.
- `createFakeReader(): ScanReader` (solo e2e) — decide dalla larghezza (`jpegSize`): **301** → `{ name: 'Sol Ring', set: 'fdc', number: '286', lang: 'en', foil: false }`; **302** → `{ name: 'Lightning Bolt', set: null, number: null, lang: 'en', foil: false }`; **303** → `{ name: 'Sol Ring', set: 'fdc', number: '286', lang: 'en', foil: true }`; ogni altra → `null`. Uso zero token, 50 ms.
- `chooseReader(config, fakeFlag: string | undefined): ScanReader` — `TAPPED_FAKE_TRANSLATOR === '1'` → finto (la stessa variabile degli e2e della fase 3).

- [ ] **Step 1: failing tests** — `scanConfig`: senza chiave `null`; predefiniti `{ model: 'claude-haiku-5-5', effort: 'low', dailyBudgetUsd: 1 }`; `SCAN_MODEL=gpt-4` → `null`; `SCAN_DAILY_BUDGET_USD=abc` → 1. `parseReading`: risposta completa; `'{'` → null; `readable: false` → null; solo nome → `set: null, number: null`; `number: '0163/280'` → `'0163'`; `set: 'FDN'` → `'fdn'`; nome vuoto e solo sigla → null. `createClaudeReader` con un `fetch` finto: il corpo della richiesta ha il modello, il blocco immagine base64 della foto e lo schema; una risposta `refusal` → `reading: null`; `usage` e `model` passano. `jpegSize`: un JPEG vero di 301×420 (generalo una volta con il Chromium di Playwright e mettilo in `tests/fixtures/scan/w301.jpg`, insieme a `w302.jpg` e `w303.jpg` (stessa altezza 420), `w640.jpg` (640×480) e `w150.jpg` (150×200), tutti sotto 5 KB) → `{ 301, 420 }`; un PNG → null; 10 byte casuali → null; un JPEG troncato prima del SOF → null. `createFakeReader` con `w302.jpg` → Lightning Bolt senza sigla.
- [ ] **Step 2: run, expect FAIL** — `pnpm exec vitest run --project unit tests/unit/scan/`.
- [ ] **Step 3: implement**.
- [ ] **Step 4: run, expect PASS**.
- [ ] **Step 5: commit** `feat(scan): lettura della foto con Claude`.

### Task 2: La scelta nell'indice

**Files:** create `src/lib/server/scan/names.ts`, `src/lib/server/scan/match.ts`; modify `src/lib/scan/types.ts`; tests `tests/unit/scan/helpers.ts` (`indexOf(cards: IndexedCard[]): SearchIndex` con `byOracleId`, `byPrinting` via `printingKey`, `trigrams` via `buildTrigrams` su nomi e nomi localizzati), `tests/unit/scan/names.test.ts`, `tests/unit/scan/match.test.ts` (carte da `makeCard` / `makePrinting` di `tests/unit/query/fixtures.ts`).

**Interfaces — Consumes:** `Reading` (Task 1), `SearchIndex`, `printingKey`, `normalize` di `src/lib/query/normalize.ts`. **Produces:**
- In `src/lib/scan/types.ts`: `Candidate = { oracleId; printingId; name /* inglese */; printedName: string | null /* nella lingua della riga, se diverso */; set; cn; lang /* della riga */; image: string | null /* image.normal */; finishes: Finish[]; trend: number | null; trendFoil: number | null; released: string }` e `ScanResult = { status: 'recognized'; candidate: Candidate; foil: boolean } | { status: 'uncertain'; candidates: Candidate[]; foil: boolean } | { status: 'unrecognized'; name: string | null }` (`name`: il nome letto, per riempire il campo di ricerca).
- `nameDistance(readNorm: string, card: IndexedCard): number | null` — la distanza di Levenshtein minima tra il nome letto (normalizzato) e i nomi della carta: `name`, ogni faccia, ogni `localized[].name` (anche spezzato su ` // `), `flavorNamesNorm`; `null` se nessuno è entro la tolleranza **`floor(lunghezza del nome della carta / 6)`**, minimo 1 dai 5 caratteri in su, 0 sotto.
- `cardsByName(index, readNorm): IndexedCard[]` — prima l'uguaglianza esatta sui nomi normalizzati (mappa nome → carte costruita una volta per indice, in una `WeakMap`), poi `index.trigrams.similar(readNorm, 10, 0.4)`; tiene solo le carte con `nameDistance` non nullo e, tra queste, quelle alla distanza minima.
- `matchReading(index, reading: Reading | null): ScanResult`, nell'ordine:
  1. `null` → non riconosciuta.
  2. `lang = reading.lang ?? 'en'`. Con sigla e numero, per ogni numero in `[number, number senza zeri iniziali]`: `byPrinting(set, n, lang)`, poi `byPrinting(set, n, 'en')` (regola della fase 4, la riga tiene `lang`). Trovata e `nameDistance` non nullo → **riconosciuta**. Trovata ma senza nome letto → **incerta** con quella stampa per prima.
  3. Altrimenti per nome (`cardsByName`; vuoto → non riconosciuta). Insieme delle stampe: quelle non `digital` e non `hidden` delle carte trovate, nella lingua letta; se nessuna, quelle inglesi (regola della fase 4); se nessuna, tutte. **Una sola** → riconosciuta; con la sigla letta, **una sola** in quel set → riconosciuta; altrimenti **incerta** con le prime 3 per: sigla uguale, poi sigla con almeno 2 lettere iniziali in comune, poi le altre; dentro ogni gruppo `released` più recente, poi numero.
  - `foil` della risposta = `reading.foil`; il browser sceglie la finitura con `finishFor` (Task 7).
- `matchName(index, name: string, lang: string): ScanResult` — il passo 3 con un nome scritto a mano (il campo delle righe non riconosciute).
- `printingsOf(index, oracleId, lang): Candidate[]` — tutte le stampe non digitali della carta come candidate, nello stesso ordine (per «Altra stampa»).

- [ ] **Step 1: failing tests** — `nameDistance`: «Lightnig Bolt» → 1; «Lightning Boltz» → 1; «Lightning Strike» → null; «Fulmine» con la stampa italiana → 0; «Delver of Secrets» per la carta a due facce → 0; «Opt» vs «Ooze» → null. `matchReading`: sigla `fdc` + 286 + `en` + «Sol Ring» → riconosciuta, la stampa giusta; **sigla e numero di Sol Ring ma nome «Lightning Bolt» → mai Sol Ring** (passa al nome: Lightning Bolt incerta o riconosciuta); «Sol Rnig» con sigla e numero → riconosciuta (tolleranza); `lang: 'it'` per una stampa con solo l'inglese → riconosciuta, `candidate.lang === 'it'`, la stampa inglese; nome «Anello Solare» con `lang: 'it'` e senza riga in basso → riconosciuta se c'è una sola stampa italiana; «Lightning Bolt» senza sigla con 5 stampe → incerta, **3** proposte, la più recente prima, quella nella lingua letta davanti; con la sigla parziale `fd` la stampa `fdc` per prima; con la sigla `slz` e due stampe in `slz` → incerta; una sola in `slz` → riconosciuta; stampe `digital` mai proposte; `reading: null` → non riconosciuta; nome che non somiglia a niente → non riconosciuta con il nome letto; numero `0286` → trova `286`. `matchName('anello solare', 'it')` → come sopra. `printingsOf` esclude le digitali.
- [ ] **Step 2: run, expect FAIL** — `pnpm exec vitest run --project unit tests/unit/scan/`.
- [ ] **Step 3: implement**.
- [ ] **Step 4: run, expect PASS**.
- [ ] **Step 5: commit** `feat(scan): scelta della stampa nell'indice`.

### Task 3: Il comando di verifica

**Files:** `package.json` (`pnpm add -D sharp`; script `"scan:eval": "node --env-file-if-exists=.env scripts/scan-eval.ts"`), create `scripts/scan-eval.ts`, `scripts/scan-score.ts`; modify `.gitignore` (`tests/scan/results/`); tests `tests/unit/scan/score.test.ts`.

**Interfaces — Consumes:** Task 1, Task 2, `loadIndex`, `createDb`, `costUsd`. **Produces:**
- Raccolta: una cartella fuori dal repository con le foto (`.jpg`, `.jpeg`, `.png`, `.webp`; un `.heic` si ferma con il messaggio `sips -s format jpeg foto.heic --out foto.jpg`) e `answers.json`: `[{ file, set, number, lang, foil, note? }]`.
- `pnpm scan:eval --dir <cartella> --check`: **gratis**. Risolve ogni risposta nell'indice del database locale (`set`/`number`/`lang`, o la stampa inglese per la regola della fase 4); scrive `<cartella>/answers-check.md`, una tabella `file | carta | set | numero | lingua | foil | anno` da far controllare al proprietario; una risposta che non si risolve o una foto senza risposta → errore con il nome del file.
- `pnpm scan:eval --dir <cartella> [--model] [--effort] [--files a.jpg,b.jpg] [--limit N]`: **spende credito**. Ogni foto si prepara come nel browser con `sharp` (`.rotate()` per l'orientamento, lato lungo 1.000 px senza ingrandire, JPEG qualità 85, metadati tolti), poi `createClaudeReader` e `matchReading`; una foto alla volta. Stampa le quattro misure con le soglie, la precisione del foil (solo informativa) e il costo; i dettagli per foto in `tests/scan/results/<ora>-<modello>.json` (non nel repository; solo nomi dei file, mai le immagini).
- `scoreRun(entries: EvalEntry[]): EvalSummary` in `scripts/scan-score.ts`, con `EvalEntry = { file; expected: { oracleId; set; cn; lang; foil; year }; result: ScanResult; latencyMs: number }`:
  - **stampa esatta** (solo `year >= 2014`): `recognized` e `candidate.set`, `candidate.cn`, `candidate.lang` uguali alla risposta; soglia `>= 0.90`;
  - **carta giusta** (tutte): `recognized` con lo stesso `oracleId`, o `uncertain` con almeno una proposta con lo stesso `oracleId`; soglia `>= 0.95`;
  - **stampa sbagliata data per certa** (tutte): `recognized` con set, numero o lingua diversi; soglia `<= 0.02`;
  - **tempo**: mediana di `latencyMs` (lettura + scelta, misurate nel comando); soglia `<= 2500` ms *(nostra scelta: 500 ms di margine per il rimpicciolimento nel browser e l'invio, che il comando non misura)*;
  - `pass: { exact, name, wrong, latency }` e `ok` = tutte vere.

- [ ] **Step 1: failing tests** — `scoreRun` su voci costruite a mano: 9 esatte su 10 moderne → `exact.rate === 0.9` e `pass.exact`; una carta del 2010 non conta per la stampa esatta ma conta per la carta giusta; un'incerta con la carta giusta tra le proposte conta per la carta giusta e non per la stampa esatta; una riconosciuta con numero diverso conta come sbagliata; 1 sbagliata su 40 → `0.025`, `pass.wrong === false`; mediana di `[100, 200, 4000]` → 200; lingua italiana con la stampa inglese (regola della fase 4) conta come esatta quando la risposta dice `it` con quella sigla e numero.
- [ ] **Step 2: run, expect FAIL** — `pnpm exec vitest run --project unit tests/unit/scan/score.test.ts`.
- [ ] **Step 3: implement** — più `scan-eval.ts` (stessi `registerHooks` di `scripts/nl-eval.ts`).
- [ ] **Step 4: run, expect PASS**; prova di `--check` con una cartella temporanea nel workspace con due foto di prova (`tests/fixtures/scan/w301.jpg` rinominata) e un `answers.json` con Sol Ring `fdc` 286 `en`: produce `answers-check.md` con «Sol Ring».
- [ ] **Step 5: commit** `feat(scan): comando di verifica della precisione`.

### Task 4: La verifica di precisione (blocca il resto)

Questo task si ferma due volte ad aspettare il proprietario: niente codice di prodotto prima della fine.

**Files:** `src/lib/server/scan/config.ts` (commento con l'esito, come quello di `nl/config.ts`); il ledger.

- [ ] **Step 1: chiedere le foto** — fermarsi e chiedere al proprietario la cartella con le circa **80 foto** (fuori dal repository): carte nuove e vecchie, inglesi e italiane, qualche foil; luce scarsa, foto storte, sfondi diversi; una carta per foto. Dal telefono in JPEG; se sono HEIC si convertono con `sips` in una copia.
- [ ] **Step 2: scrivere le risposte** — guardare ogni foto (Read) e scrivere `answers.json` nella cartella (sigla, numero, lingua, foil; `note` per i dubbi). Lanciare `pnpm scan:eval --dir <cartella> --check` finché non dà errori.
- [ ] **Step 3: far controllare l'elenco** — fermarsi, mandare al proprietario `answers-check.md` e aspettare il suo OK (o le sue correzioni, poi di nuovo `--check`).
- [ ] **Step 4: misurare** — `pnpm scan:eval --dir <cartella>` con il modello predefinito. Expected: `ok: true`. Scrivere i numeri nel ledger e nel commento di `config.ts` (data, modello, le quattro misure, costo della prova).
- [ ] **Step 5: se una soglia non tiene** — prima una regolazione del prompt o della tolleranza, **una sola volta**, rimisurando; se ancora sotto: **fermarsi** e tornare dal proprietario con i numeri e le alternative della spec (modello più capace, con il costo per foto; un'altra strada). Nessun task successivo senza la sua decisione.
- [ ] **Step 6: commit** `docs(scan): esito della verifica di precisione` (solo il commento in `config.ts` e le eventuali regolazioni, mai foto né risposte).

### Task 5: Database e servizio della scansione

**Files:** `src/lib/server/db/tables.ts` (+ `pnpm db:generate --name scan`, prettier su `migrations/meta`), `src/env.ts` (`SCAN_MODEL`, `SCAN_EFFORT`, `SCAN_DAILY_BUDGET_USD`), create `src/lib/server/scan/service.ts`, `src/lib/server/scan/instance.ts`, `src/lib/server/scan/retention.ts`; modify `src/lib/server/prices/run-prices.ts` (`purgeScans` accanto a `purgeNl`); tests `tests/int/scan-service.test.ts`, `tests/int/run-prices.test.ts`, `tests/unit/deploy/image-files.test.ts`.

**Interfaces — Consumes:** Task 1, Task 2. **Produces:**
- `scan_requests` (registro, **senza utente né foto**): `id bigserial`, `created_at timestamptz DEFAULT now()`, `status text` (`'recognized' | 'uncertain' | 'unrecognized' | 'error'`), `model text`, `prompt_version text`, `input_tokens`, `output_tokens`, `cost_usd numeric(10,6)`, `latency_ms`, `match_ms`; indice su `created_at`. Si tiene 180 giorni.
- `scan_usage` (contatore del giorno): `user_id` FK `users` `ON DELETE CASCADE`, `day date`, `count integer`; PK `(user_id, day)`. Si cancella dal giorno dopo.
- `createScanService({ db, config: ScanConfig | null, reader: ScanReader | null, index: () => SearchIndex | null, now? })` con `scan(userId: string, photo: Uint8Array): Promise<ScanOutcome>`, `ScanOutcome = ScanResult | { status: 'disabled' | 'loading' | 'budget' | 'limited' | 'error' }`. Ordine: spenta → indice in caricamento → budget (somma di `cost_usd` da mezzanotte UTC `>= dailyBudgetUsd`) → **prenotazione** della foto con un solo `INSERT … ON CONFLICT (user_id, day) DO UPDATE SET count = scan_usage.count + 1 WHERE scan_usage.count < 300 RETURNING count` (nessuna riga → `limited`) → lettura → scelta → una riga di registro. Una lettura che lancia → riga `error` e `{ status: 'error' }`; nel log solo `[scan] read failed: <messaggio>`, mai la foto. La foto prenotata conta anche se fallisce (costa lo stesso).
- `scanService()` e `scanEnabled(): boolean` in `instance.ts` (come `nl/instance.ts`, con `chooseReader(config, TAPPED_FAKE_TRANSLATOR)`).
- `purgeScans(sql, now?): Promise<{ requests: number; usage: number }>`.

- [ ] **Step 1: failing tests** — con un lettore finto iniettato: Sol Ring leggibile → `recognized`, una riga di registro con token e costo, `scan_usage.count === 1`; `config: null` → `disabled` e nessuna scrittura; indice `null` → `loading`; registro di oggi a 1 $ → `budget`, nessuna chiamata al lettore, contatore fermo; contatore a 300 → `limited`, nessuna chiamata; **contatore a 299 e tre `scan` in parallelo → una sola lettura, due `limited`**; lettore che lancia un errore con la foto nel messaggio → `error`, riga `error`, e nessuna chiamata a `console.error` contiene il base64 della foto né i suoi byte; il registro non ha colonne con l'utente; `purgeScans` cancella righe di 181 giorni e il contatore di ieri, non quelli di oggi; `runPrices` chiama `purgeScans` e un suo errore non ferma il job. Il test dell'immagine passa.
- [ ] **Step 2: run, expect FAIL** — `pnpm exec vitest run --project int tests/int/scan-service.test.ts tests/int/run-prices.test.ts`.
- [ ] **Step 3: implement**.
- [ ] **Step 4: run, expect PASS**; `pnpm test:int` (i test di schema si aggiornano); `pnpm exec vitest run --project unit tests/unit/deploy/`.
- [ ] **Step 5: commit** `feat(scan): budget, limite per persona e registro senza foto`.

### Task 6: Le rotte della scansione e la conferma

**Files:** create `src/lib/server/api/scan.ts`, `src/routes/api/me/scan/+server.ts` (`POST`), `src/routes/api/me/scan/lookup/+server.ts` (`GET`), `src/routes/api/me/scan/printings/+server.ts` (`GET`), `src/routes/api/me/scan/confirm/+server.ts` (`POST`); modify `src/lib/server/deck/repo.ts` (`addToMain`); tests `tests/int/scan-api.test.ts`, `tests/int/deck-repo.test.ts`, `tests/int/permissions.test.ts` (righe nuove; variabili `SCAN_*` nel mock dell'ambiente).

**Interfaces — Consumes:** Task 2, Task 5, `importItems`, `meRoute`, `DECK_ID_RE`, `DECK_LIMITS`. **Produces:**
- `POST /api/me/scan`, multipart con il campo `photo`, controlli in quest'ordine: senza account 401; scansione spenta (`scanEnabled()`) → 503 `disabled` senza leggere il corpo; `content-length` oltre `photoBytes + 64 KB` o file oltre `photoBytes` → 413 `too-large`; non un file, tipo diverso da `image/jpeg`, `jpegSize` nullo o lato minore sotto `minSide` → 400 `invalid` (prima del servizio: niente contatore, niente Claude). Risultati: le tre forme di `ScanResult` → 200; `disabled` → 503 `disabled`; `loading` → 503 `loading`; `budget` → 503 `budget`; `limited` → 429 `limited`; `error` → 502 `error`. Sempre `no-store`.
- `GET /api/me/scan/lookup?name=&lang=` → 200 `ScanResult` di `matchName` (nome 1–100 caratteri, altrimenti 400; `lang` non valida → `en`); indice in caricamento → 503. Non conta come foto.
- `GET /api/me/scan/printings?oracleId=&lang=` → 200 `{ candidates }` di `printingsOf`; carta sconosciuta → 404.
- `POST /api/me/scan/confirm` JSON `{ target: 'collection' | 'deck', deckId?: string, alsoCollection?: boolean, rows: ConfirmRow[] }` con `ConfirmRow = { oracleId; printingId; finish: Finish; lang: string; condition: Condition; quantity: number }` (in `src/lib/scan/types.ts`, lo usa anche il Task 7), righe **dalla più vecchia**: da 1 a `confirmRows` righe, ognuna controllata come in `setCollectionItemApi` (stampa nota, finitura della stampa, lingua, condizione, quantità 1–9999), altrimenti 400 con l'indice della riga. `collection` → `importItems(…, 'add')` (`limit` → 422). `deck` → `addToMain`, poi, con `alsoCollection`, `importItems`; risposta `{ deck: 'ok' | null, collection: 'ok' | 'limit' | null }`; deck non trovato (o di un altro) → 404; deck oltre il limite → 422 e niente salvato in nessuno dei due.
- `addToMain(db, userId, deckId, cards: { oracleId; printingId; cardName; quantity }[]): Promise<'ok' | 'not-found' | 'limit'>` — una transazione: le carte con lo stesso `oracleId` si sommano e tengono la **prima** stampa; una riga già nel main somma le copie e **tiene la sua stampa**; oltre `copiesPerRow` o `rowsPerDeck` → `'limit'` e niente salvato; `updated_at` del deck aggiornato.

- [ ] **Step 1: failing tests** — API con il servizio finto di e2e (fake reader): `w301.jpg` → 200 riconosciuta Sol Ring; `w302.jpg` → incerta con 3 proposte; `w640.jpg` → non riconosciuta; un PNG → 400; 10 byte → 400; un JPEG 150×200 → 400; 2,1 MB → 413; nessuno di questi tocca `scan_usage`; `lookup?name=sol%20rnig` → riconosciuta; `printings` di una carta sconosciuta → 404. Conferma: 2 righe nella collezione → `collection: 'ok'` e le righe ci sono con la lingua e la condizione mandate; verso un deck con `alsoCollection` → main sommato e collezione aggiornata; finitura `foil` su una stampa solo non foil → 400 con l'indice; deck di un altro → 404 e collezione intatta. `addToMain`: carta già nel main con la stampa A, scansionata con B → copie sommate, resta A; due righe nuove della stessa carta (B poi C) → B; oltre 250 copie → `'limit'` e il deck com'era. Permessi: `POST /api/me/scan` → `{ anon: 401, owner: 503, other: 503 }` (scansione spenta nel mock); `lookup` e `printings` → `api`; `confirm` con una riga valida verso la collezione → `api`.
- [ ] **Step 2: run, expect FAIL** — `pnpm exec vitest run --project int tests/int/scan-api.test.ts tests/int/deck-repo.test.ts tests/int/permissions.test.ts`.
- [ ] **Step 3: implement**.
- [ ] **Step 4: run, expect PASS**.
- [ ] **Step 5: commit** `feat(scan): rotte della scansione e conferma verso collezione e deck`.

### Task 7: La raffica nel browser

**Files:** create `src/lib/scan/rows.ts`, `src/lib/scan/queue.ts`, `src/lib/scan/storage.ts`, `src/lib/scan/image.ts`; tests `tests/unit/scan/rows.test.ts`, `tests/unit/scan/queue.test.ts`, `tests/unit/scan/storage.test.ts`, `tests/unit/scan/image.test.ts`.

**Interfaces — Consumes:** `Candidate`, `ScanResult` (Task 2), `SCAN_LIMITS`. **Produces:**
- `type RowState = 'reading' | 'recognized' | 'uncertain' | 'unrecognized' | 'error' | 'lost'`; `ScanRow = { id: string; seq: number /* ordine di scatto */; state: RowState; candidate: Candidate | null; candidates: Candidate[]; finish: Finish; quantity: number; condition: Condition; lang: string; readName: string | null; error: 'budget' | 'limited' | 'disabled' | 'loading' | 'invalid' | 'too-large' | 'error' | null }`.
- Funzioni pure in `rows.ts` (restituiscono un nuovo array; l'elenco è dall'ultima alla prima): `addReading(rows, id, seq)`, `applyResult(rows, id, result: ScanResult)`, `applyError(rows, id, error)`, `choose(rows, id, candidate)`, `setFinish(rows, id, finish)`, `setQuantity(rows, id, q)` (1–9999), `setCondition(rows, id, c)`, `removeRow(rows, id)`, `restore(rows)` (`reading` → `lost`), `finishFor(candidate, foil: boolean): Finish` (foil richiesto: `foil`, se no `etched`, se no `nonfoil`; non foil: `nonfoil`, se no la prima disponibile), `rowPrice(row): number | null` (`trendFoil` per `foil`/`etched`, `trend` per `nonfoil`), `totals(rows): { cards: number; value: number; unpriced: number; unresolved: number }` (solo le riconosciute contano carte e valore), `confirmRows(rows): ConfirmRow[]` (solo riconosciute, **dalla più vecchia**).
- **Doppioni**: quando `applyResult` o `choose` rende riconosciuta una riga con la stessa `printingId`, `finish` e `lang` di un'altra riga riconosciuta, la quantità va su quella che c'era già e la nuova sparisce.
- `createQueue<T>(limit: number, work: (job: T) => Promise<void>): { push(job: T): void; running(): number; waiting(): number }` — al più `limit` lavori insieme, partono nell'ordine di arrivo; un lavoro che lancia non ferma la coda.
- `storageKey(userId) = 'tapped.scan.v1.' + userId`; `saveRows(storage: Storage | null, userId, rows)` (elenco vuoto → chiave tolta) e `loadRows(storage, userId): ScanRow[]` (JSON rovinato o di un'altra versione → `[]`, e passa da `restore`); ogni accesso dentro `try/catch`.
- `targetSize(w, h, longSide = 1000): { width; height }` (mai ingrandire); `coverCrop(video: { w; h }, view: { w; h }, guide: { x; y; w; h }, margin = 0.08): { sx; sy; sw; sh }` — il rettangolo della cornice (in pixel della vista, video con `object-fit: cover`) riportato nei pixel del video, allargato del margine e tenuto dentro il fotogramma. Solo browser, senza test unitari (li copre l'e2e): `photoFromVideo(video, crop): Promise<Blob>` e `photoFromFile(file): Promise<Blob>` (`createImageBitmap(file, { imageOrientation: 'from-image' })`), entrambi ridisegnati su canvas e `toBlob('image/jpeg', 0.85)`.

- [ ] **Step 1: failing tests** — `rows`: una lettura aggiunta va in cima; riconosciuta con `foil: true` su una stampa con foil → `finish: 'foil'`; la stessa stampa due volte → una riga con quantità 2; una incerta scelta uguale a una riga esistente → si fonde; stessa stampa ma finitura diversa → due righe; `restore` trasforma `reading` in `lost` e lascia le altre; `totals` con una riga senza prezzo → `unpriced: 1`; `confirmRows` esclude incerte, non riconosciute, errori e perse, ed è in ordine di scatto. `queue`: 5 lavori con promesse controllate → 3 in corso, 2 in attesa; chiuso il primo parte il quarto, poi il quinto; un lavoro che lancia → il successivo parte. `storage`: salva e ritrova; JSON rovinato → `[]`; `localStorage` che lancia → `[]` senza errori; un altro utente non trova l'elenco; una riga `reading` salvata torna `lost`. `image`: `targetSize(4000, 3000)` → `1000×750`; `(800, 600)` → uguale; `coverCrop` con video 1920×1080 in una vista 400×800 e la cornice centrale → un rettangolo dentro il fotogramma con il rapporto della cornice.
- [ ] **Step 2: run, expect FAIL** — `pnpm exec vitest run --project unit tests/unit/scan/`.
- [ ] **Step 3: implement**.
- [ ] **Step 4: run, expect PASS**.
- [ ] **Step 5: commit** `feat(scan): righe, coda e salvataggio della raffica nel browser`.

### Task 8: La pagina «Scansiona»

**Files:** create `src/routes/scan/+page.server.ts`, `src/routes/scan/+page.svelte`, `src/lib/ui/ScanCamera.svelte`, `src/lib/ui/ScanRow.svelte`, `src/lib/ui/ScanFinish.svelte`; modify `src/lib/ui/UserMenu.svelte` (link «Scansiona» dopo «Collezione»), `src/routes/collection/+page.svelte` (pulsante «Scansiona carte»), `src/routes/privacy/+page.svelte`, `messages/*.json`; tests `tests/int/scan-page.test.ts`, `tests/int/permissions.test.ts` (`scan` nei `DIRS`).

**Interfaces — Consumes:** Task 6 (rotte), Task 7 (logica), `AddToDeck`/`recentDecks` per i nomi dei deck. **Produces:** `load` di `/scan` (`private, no-store`, senza `requireUser`): `{ signedIn: false }` senza account; altrimenti `{ signedIn: true, enabled: scanEnabled(), userId, decks: recentDecks(db, user.id, 100) }`. `<meta name="robots" content="noindex">`.

Pagina, dall'alto:
- Senza account: «Per scansionare le carte serve un account: ogni foto la legge un modello di Anthropic e ha un costo.» e «Accedi» verso il login con ritorno a `/scan`. Scansione spenta: «La scansione non è disponibile su questo sito.»
- Totale in cima: «{cards} carte · {valore}» (euro), più «{n} da sistemare» e «{n} senza prezzo» quando ci sono.
- `ScanCamera`: `getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 } } })`, all'apertura se il permesso è già dato (`navigator.permissions.query({ name: 'camera' })` → `granted`), altrimenti dopo il tocco su «Usa la fotocamera» *(nostra scelta: il browser non chiede il permesso prima che la persona lo voglia)*; video con `object-fit: cover` e la cornice a forma di carta (rapporto 63:88, alta il 80% della vista); pulsante grande **«Scatta»**, mai disattivato dalla coda. Senza fotocamera o con permesso negato: «La fotocamera non è disponibile: carica le foto dal dispositivo.» Sempre presente **«Carica foto»** (`<input type="file" accept="image/*" multiple>`). La fotocamera si spegne lasciando la pagina.
- Nota: «Le carte senza sigla e numero in basso, cioè prima del 2014 circa, si riconoscono dal nome e più spesso restano incerte.»
- Elenco (`ScanRow`, l'ultima in alto): miniatura della stampa (durante la lettura un riquadro vuoto), nome (e quello stampato se diverso), «FDC 286 · EN», interruttore **Foil** (solo se la stampa ha entrambe le finiture), quantità, condizione (Near Mint all'inizio), prezzo, stato a parole: «In lettura…», «Riconosciuta», «Incerta: scegli la stampa» (le proposte come pulsanti con miniatura, sigla, numero e lingua), «Non riconosciuta: cerca per nome» (campo con suggerimenti da `/api/autocomplete`, poi `lookup`), «Errore: riprova» (pulsante «Riprova» finché la foto è in memoria), «Foto non più disponibile: scattala di nuovo»; per `budget`: «Scansione in pausa fino a mezzanotte (UTC): raggiunto il limite di spesa di oggi.»; per `limited`: «Hai raggiunto le 300 foto di oggi.». Ogni riga: «Altra stampa» (`printings`, in un `<dialog>`) e «Togli».
- Una regione `aria-live="polite"` annuncia «Sol Ring: riconosciuta», «Lightning Bolt: incerta» ecc. a ogni cambio di stato.
- `ScanFinish`: **«Aggiungi alla collezione»** e **«Aggiungi a un deck»** (scelta del deck, casella **«Aggiungi anche alla collezione»** attiva, «Il foil non passa al deck: il deck tiene una riga per carta, senza finitura.»). Con righe da sistemare: «{n} righe da sistemare saranno escluse.» e «Escludi e continua». Riuscita: avviso con il link alla collezione o al deck, elenco svuotato. Più «Svuota l'elenco», con conferma nella pagina.
- Stato: righe in `$state`, salvate con `saveRows` a ogni cambio e caricate con `loadRows` in `onMount`; le foto restano in una `Map` in memoria solo per «Riprova», tolte quando la riga si risolve.
- Privacy, titolo «Scansione delle carte»: le foto vanno ad Anthropic solo per leggerle e non le salviamo, né sul server né nei log; teniamo per 180 giorni, senza sapere di chi, solo l'esito e il costo di ogni lettura; per il limite di 300 foto al giorno contiamo le tue foto di oggi, e il conteggio si cancella il giorno dopo; l'elenco della raffica resta nel tuo browser finché non lo confermi o lo svuoti.

- [ ] **Step 1: failing tests** — `load` senza account → `{ signedIn: false }`; con account e scansione spenta → `enabled: false`; con un deck → il deck nei `decks`. Permessi: `scan/+page.server.ts` `load` → `{ anon: 'ok', owner: 'ok', other: 'ok' }`.
- [ ] **Step 2: run, expect FAIL** — `pnpm exec vitest run --project int tests/int/scan-page.test.ts tests/int/permissions.test.ts`.
- [ ] **Step 3: implement** — più testi it/en e `pnpm paraglide`.
- [ ] **Step 4: run, expect PASS**; `pnpm check`; controllo a occhio a 1280 e 375 px (`pnpm build` e la pagina con il lettore finto).
- [ ] **Step 5: commit** `feat(scan): pagina Scansiona`.

### Task 9: Dal principio alla fine

**Files:** create `tests/e2e/scan.spec.ts`; modify `deploy/docker-compose.prod.yml` (`SCAN_MODEL`, `SCAN_EFFORT`, `SCAN_DAILY_BUDGET_USD` all'`app`), `deploy/.env.example`, `.env.example`, `docs/deploy.md` (§14 «Scansione delle carte»: le variabili, il budget, il comando di verifica e dove si tengono le foto della raccolta).

- [ ] **Step 1: e2e** (utente finto; nel file `test.use({ permissions: ['camera'], launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] } })`): senza account `/it/scan` mostra la spiegazione e «Accedi»; con account, «Carica foto» con `w301.jpg`, `w302.jpg`, `w640.jpg` → tre righe: Sol Ring «Riconosciuta» con il prezzo, Lightning Bolt «Incerta» con 3 proposte, una «Non riconosciuta»; scelta la prima proposta → riconosciuta; nella riga non riconosciuta «Sol Ring» nel campo → riconosciuta e **fusa** con la prima (quantità 2); il totale dice le carte giuste; ricaricando la pagina l'elenco è ancora lì; «Aggiungi alla collezione» → la collezione contiene Sol Ring ×2; l'elenco è vuoto. Con la fotocamera finta: «Usa la fotocamera», «Scatta» due volte di fila senza aspettare → due righe. Verso un deck: carica `w301.jpg` e `w303.jpg` (foil) → due righe; «Aggiungi a un deck» con il deck creato nel test → il main ha Sol Ring ×2 e la collezione le due righe. La regione `aria-live` contiene «Sol Ring: riconosciuta». Il menu dell'utente ha «Scansiona».
- [ ] **Step 2: run** — `pnpm build` e `PW_SKIP_BUILD=1 pnpm exec playwright test tests/e2e/scan.spec.ts`; correggere ciò che trova.
- [ ] **Step 3: verify** — `pnpm check`, `pnpm lint`, `pnpm test`, `pnpm test:int`, tutta la suite e2e; controllo a occhio di `/scan` a 1280 e 375 px, con la fotocamera finta.
- [ ] **Step 4: commit** `test(scan): la raffica dal principio alla fine; deploy e documentazione`.
