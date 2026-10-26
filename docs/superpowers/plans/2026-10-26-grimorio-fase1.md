# Grimorio fase 1 — Piano di implementazione

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** un motore di ricerca pubblico per carte Magic: sintassi compatibile Scryfall, ricerca multilingua in pochi millisecondi, interfaccia scura con vista divisa, aggiornato ogni giorno dai bulk data di Scryfall.

**Architecture:** un worker giornaliero importa i bulk di Scryfall in Postgres, scrivendo prima in tabelle di staging. Il server SvelteKit costruisce da Postgres un indice in memoria e lo ricarica a ogni `NOTIFY cards_updated`. Una libreria TypeScript pura (`src/lib/query`) contiene parser e operatori e serve sia al server per filtrare sia al browser per evidenziare la sintassi. Le pagine sono renderizzate lato server e parlano con il motore tramite funzioni server-side e API JSON.

**Tech Stack:**
- Node 24 LTS, pnpm (via `corepack enable`), TypeScript strict
- SvelteKit 2 + Svelte 5 (rune), `adapter-node`, Tailwind CSS 4, Paraglide JS 2
- PostgreSQL 17, Drizzle ORM + drizzle-kit, driver `postgres` (postgres.js)
- `stream-json`, `re2js`
- Vitest, `@testcontainers/postgresql`, Playwright
- Docker Compose, Caddy, supercronic, GitHub Actions

**Spec:** `docs/superpowers/specs/2026-10-26-grimorio-fase1-design.md`. Chi esegue legge sia questo piano sia la specifica. Dove la specifica fissa un valore, vale la specifica.

## Global Constraints

- TypeScript `strict: true`. Nessun `any` esplicito nel codice di `src/lib/query`.
- `src/lib/query/**` non importa nulla da `src/lib/server/**`, da Node o da dipendenze npm, con una sola eccezione: `re2js`.
- Ogni richiesta a Scryfall invia `User-Agent: Grimorio/<versione package.json> (+<SCRYFALL_CONTACT>)` e `Accept: application/json`. Al massimo 10 richieste al secondo, cioè almeno 100 ms tra due richieste.
- Le immagini si linkano dal CDN di Scryfall. Non si scaricano e non si ritagliano nascondendo artista o copyright.
- Paginazione: 60 risultati per pagina. Cache LRU: 1.000 voci.
- Regex: eseguite solo con RE2JS, lunghezza massima 200 caratteri.
- Rate limit API: 120 richieste al minuto per IP, oltre il limite `429` con `Retry-After`.
- Import alle 04:00 UTC. Il controllo di sanità annulla se le carte calano di oltre il 5%.
- Fuzzy "forse cercavi": similarità a trigrammi ≥ 0,3, al massimo 5 suggerimenti.
- Obiettivo: p95 di una ricerca lato server < 20 ms.
- Tema: fondo `#141417`, superfici `#1E1E22`, bordi `#2C2C2A`, testo `#F1EFE8`, testo secondario `#B4B2A9`. Accenti come da specifica §8.4.
- Testi dell'interfaccia in italiano e inglese, mai scritti nel codice dei componenti: passano sempre da Paraglide.
- Footer: credito a Scryfall e avviso della Wizards of the Coast Fan Content Policy su ogni pagina.

## Deviazioni consapevoli dalla specifica

1. **Scambio delle tabelle (§4.2 punto 7).** Invece di rinominare le tabelle, il piano usa `DELETE` + `INSERT … SELECT` dalle staging in un'unica transazione. Così le foreign key restano valide e i lettori continuano a vedere i dati vecchi fino al commit, invece di restare bloccati. Il comportamento osservabile (aggiornamento atomico) è identico.
2. **`image_uris` (§5).** Contiene sempre un array di oggetti, uno per faccia: `[{ small, normal, large, art_crop }]`. Per le carte multi-faccia l'array viene compilato da `card_faces`. Così l'indice non deve mai leggere `data`.
3. **Suite di compatibilità in CI (§10).** Gira in un workflow notturno: importa i dati completi e confronta i risultati con Scryfall interrogato in quel momento, invece di usare fixture vecchie. Una fixture vecchia di settimane darebbe falsi errori appena escono carte nuove. Sui push gira solo con dati locali, se ci sono.
4. **`include:extras` (in aggiunta a §6.2).** Come Scryfall, la ricerca esclude di default le carte "extra" (token, emblemi, art series…). `include:extras` le include. Senza questa regola la compatibilità non arriverebbe al 95%.

## Review Focus

1. **Carte multi-faccia** (split, bifronte, adventure): cercare il nome di una sola faccia, o un testo che sta solo sulla seconda faccia, deve trovare la carta. Test nei Task 6 e 11.
2. **Input con accenti, apostrofi tipografici e maiuscole** (`"l’Ira"`, `ÀRIA`): deve trovare quanto trova la versione semplice. Test nei Task 2 e 12.
3. **Query vuota, fatta solo di negazioni o di soli modificatori** (`""`, `-t:land`, `order:mv`): la query vuota non cerca; la sola negazione filtra su tutte le carte; i soli modificatori restituiscono tutte le carte ordinate. Test nel Task 12.
4. **Pagina oltre la fine o non valida** (`page=9999`, `page=-1`, `page=abc`): risultati vuoti con `hasMore: false`, oppure pagina 1 se il valore non è valido, mai un errore 500. Test nel Task 14.
5. **Server avviato con il database vuoto, o mentre l'indice si sta costruendo**: le API rispondono `503 { error: { message } }` con il testo "Dati in caricamento" e le pagine mostrano lo stesso messaggio. Niente crash, niente zero risultati spacciati per veri. Test nel Task 13.

---

## Mappa dei file

```
package.json, svelte.config.js, vite.config.ts, tsconfig.json, drizzle.config.ts, project.inlang/
messages/it.json, messages/en.json                 testi UI (Paraglide)
src/lib/query/
  normalize.ts      normalize(), isCJK()
  ast.ts            tipi AST, Token, Op, Value, Span
  lexer.ts          tokenize()
  parser.ts         parse()
  colors.ts         maschere colore, parseColorValue(), compareMask()
  types.ts          IndexedCard, IndexedPrinting, Predicate, OperatorDef
  operators/        text.ts, numeric.ts, printing.ts, legality.ts, is.ts, index.ts (registro)
  compile.ts        compileQuery()
  levenshtein.ts    suggestKey()
src/lib/server/
  db/schema.ts, db/client.ts, db/migrations/
  scryfall/client.ts, scryfall/map.ts
  import/run-import.ts, import/staging.ts, import/partitions.ts
  index/build.ts, index/trigrams.ts, index/holder.ts
  search/search.ts, search/cache.ts, search/autocomplete.ts
  rate-limit.ts
  pages/card.ts, pages/sets.ts
src/lib/ui/
  accent.ts, SearchBar.svelte, ManaPips.svelte, ManaCost.svelte, ResultsSplit.svelte,
  ResultsGrid.svelte, ResultsText.svelte, CardPreview.svelte, Footer.svelte, keyboard.ts
src/routes/          hooks.server.ts, [[locale]]/..., api/..., sitemap.xml/
worker/import.ts     entry del job
scripts/fixtures.ts, scripts/compat.ts
tests/unit, tests/int, tests/compat, tests/bench, tests/e2e, tests/fixtures/
deploy/Dockerfile, deploy/docker-compose.prod.yml, deploy/Caddyfile, deploy/crontab, deploy/backup.sh
.github/workflows/ci.yml, .github/workflows/nightly-compat.yml, .github/workflows/deploy.yml
```

---

## Milestone A — Fondamenta

### Task 1: Scaffold del progetto

**Files:**
- Create: progetto SvelteKit nella root, `docker-compose.yml` (solo Postgres 17 per sviluppo), `.env.example`, `vitest.config.ts`, `tests/unit/smoke.test.ts`

**Interfaces:**
- Produces:
  - script pnpm `dev`, `build`, `check`, `lint`, `test` (Vitest unit), `test:int` (Vitest con `tests/int`), `test:e2e` (Playwright), `db:generate`, `db:migrate`;
  - variabili d'ambiente `DATABASE_URL`, `SCRYFALL_CONTACT`, `HEALTHCHECK_URL` (opzionale), `PUBLIC_SITE_URL`.

- [ ] **Step 1:** `corepack enable`, poi `pnpm dlx sv create . --template minimal --types ts` e gli add-on `tailwindcss`, `paraglide` (lingue `it`, `en`), `vitest`, `playwright`, `eslint`, `prettier`, `drizzle` (postgres.js). Imposta `adapter-node`, `"engines": { "node": ">=24" }` e `strict: true`.
- [ ] **Step 2:** scrivi `tests/unit/smoke.test.ts` con `expect(1 + 1).toBe(2)` ed esegui `pnpm test`. Atteso: 1 test PASS.
- [ ] **Step 3:** `docker compose up -d`, poi `pnpm check && pnpm lint`. Atteso: 0 errori.
- [ ] **Step 4:** commit `chore: scaffold SvelteKit, Tailwind, Paraglide, Drizzle, Vitest, Playwright`.

---

## Milestone B — Libreria di query (TypeScript puro)

### Task 2: Normalizzazione dei testi

**Files:**
- Create: `src/lib/query/normalize.ts`
- Test: `tests/unit/query/normalize.test.ts`

**Interfaces:**
- Produces:
  - `normalize(text: string): string`
  - `isCJK(text: string): boolean`

- [ ] **Step 1: test che falliscono**

```ts
expect(normalize('Èlite Città')).toBe('elite citta');
expect(normalize('l’Ira')).toBe("l'ira");
expect(normalize('ÀRIA')).toBe('aria');
expect(normalize('Ætherize')).toBe('aetherize');
expect(normalize('稲妻')).toBe('稲妻');
expect(normalize('번개')).toBe('번개');          // niente scomposizione in jamo
expect(isCJK('稲妻')).toBe(true); expect(isCJK('Fulmine')).toBe(false);
```

- [ ] **Step 2:** `pnpm test normalize`. Atteso: FAIL, modulo mancante.
- [ ] **Step 3:** implementa la funzione.
  - Se `isCJK(text)`: `text.normalize('NFKC').toLowerCase()`.
  - Altrimenti: `NFKD`, rimozione di `\p{M}`, sostituzioni `æ→ae`, `œ→oe`, `ß→ss`, `’‘ʼ→'`, poi `toLowerCase()`.
  - `isCJK` controlla gli script Han, Hiragana, Katakana e Hangul con `\p{Script=…}`.
- [ ] **Step 4:** `pnpm test normalize`. Atteso: PASS.
- [ ] **Step 5:** commit `feat(query): normalizzazione testi multilingua`.

### Task 3: Lexer e parser

**Files:**
- Create: `src/lib/query/ast.ts`, `src/lib/query/lexer.ts`, `src/lib/query/parser.ts`
- Test: `tests/unit/query/lexer.test.ts`, `tests/unit/query/parser.test.ts`

**Interfaces:**
- Produces (in `ast.ts`):

```ts
export type Span = { start: number; end: number };
export type Op = ':' | '=' | '!=' | '<' | '<=' | '>' | '>=';
export type Value = { type: 'word' | 'string' | 'regex'; raw: string };   // raw senza virgolette/slash
export type Node =
  | { kind: 'and'; children: Node[]; span: Span }
  | { kind: 'or'; children: Node[]; span: Span }
  | { kind: 'not'; child: Node; span: Span }
  | { kind: 'term'; key: string | null; op: Op; value: Value; span: Span; keySpan?: Span }  // key null = nome
  | { kind: 'exact'; value: string; span: Span };
export type ParseError = { message: string; start: number; end: number };
export type ParseResult = { ok: true; ast: Node | null } | { ok: false; error: ParseError };
export type TokenType = 'key' | 'op' | 'word' | 'string' | 'regex' | 'lparen' | 'rparen' | 'or' | 'neg' | 'bang' | 'error';
export type Token = { type: TokenType; start: number; end: number; text: string };
```

- Produces:
  - `tokenize(input: string): Token[]`. Non lancia mai eccezioni: le parti non chiuse diventano un token `error`.
  - `parse(input: string): ParseResult`. Una query vuota o di soli spazi dà `{ ok: true, ast: null }`.

- [ ] **Step 1: test che falliscono.** Assert principali:

```ts
parse('t:creature c:r')        // and[ term(t,:,creature), term(c,:,r) ]
parse('a or b c')              // or[ term(null,a), and[term(null,b), term(null,c)] ]
parse('-(t:land or t:token)')  // not(or[...])
parse('mv>=3')                 // term(mv,'>=',word '3')
parse('o:"draw a card"')       // value {type:'string', raw:'draw a card'}
parse('o:/^\\{T\\}:/')          // value {type:'regex', raw:'^\\{T\\}:'}
parse('!"Lightning Bolt"')     // exact('Lightning Bolt')
parse('t:goblin AND c:r')      // AND ignorato: and[2 term]
parse('OR')                    // trattato come parola: term(null,'OR')
parse('(t:land')               // ok:false, error.start === 0, message contiene 'parentesi'
parse('o:"draw')               // ok:false, error.start === 2
parse('mv>=')                  // ok:false, errore sull'operatore senza valore
parse('   ')                   // ok:true, ast:null
// span: parse('c:r t:elf') → secondo term span {start:4,end:9}
tokenize('t:elf (') // [key, op, word, error]
```

- [ ] **Step 2:** `pnpm test parser lexer`. Atteso: FAIL.
- [ ] **Step 3:** implementa lexer e parser a discesa ricorsiva secondo la grammatica della specifica §6.1.
  - Una `KEY` è `[a-zA-Z]+` seguita subito da un operatore.
  - `or` è un operatore solo tra due espressioni; in testa o in coda è una parola.
  - I messaggi d'errore sono in italiano e restano brevi, perché l'interfaccia li mostra così come sono.
- [ ] **Step 4:** `pnpm test parser lexer`. Atteso: PASS.
- [ ] **Step 5:** commit `feat(query): lexer e parser con posizioni ed errori`.

### Task 4: Colori

**Files:**
- Create: `src/lib/query/colors.ts`
- Test: `tests/unit/query/colors.test.ts`

**Interfaces:**
- Produces:

```ts
export const W = 1, U = 2, B = 4, R = 8, G = 16;
export type ColorValue = { kind: 'mask'; mask: number } | { kind: 'colorless' } | { kind: 'multicolor' };
export function maskFromLetters(letters: string[]): number;              // ['R','G'] → 24
export function parseColorValue(raw: string): ColorValue | null;         // null = valore non valido
export function matchColor(cardMask: number, op: Op, v: ColorValue, defaultColon: '>=' | '<='): boolean;
```

- [ ] **Step 1: test che falliscono.** Coprono:
  - lettere `wubrg` in qualsiasi ordine e con maiuscole;
  - `red`/`rosso`, `blue`/`blu`, `black`/`nero`, `white`/`bianco`, `green`/`verde`;
  - `c`/`colorless`/`incolore`, `m`/`multicolor`/`multicolore`;
  - le 10 gilde e le 10 frazioni (`azorius`→W|U, `grixis`→U|B|R, `abzan`→W|B|G, `temur`→G|U|R…);
  - `parseColorValue('xyz') === null`;
  - semantica di `matchColor` come da §6.3:
    - `c:rg` con carta RGW → true; `c=rg` con RGW → false; `c<=rg` con R → true;
    - `c:c` con maschera 0 → true; `c:m` con maschera R → false e con RG → true;
    - `id:` (defaultColon `<=`): `id:rg` con carta R → true, con carta RW → false;
    - `c!=r` con R → false.
- [ ] **Step 2:** `pnpm test colors`. Atteso: FAIL.
- [ ] **Step 3:** implementa le funzioni con la tabella di alias e le operazioni bit a bit della §6.3.
- [ ] **Step 4:** `pnpm test colors`. Atteso: PASS.
- [ ] **Step 5:** commit `feat(query): colori, gilde, frazioni`.

### Task 5: Tipi dell'indice e registro degli operatori

**Files:**
- Create: `src/lib/query/types.ts`, `src/lib/query/operators/index.ts`, `src/lib/query/levenshtein.ts`
- Create: `tests/unit/query/fixtures.ts`, un costruttore di `IndexedCard` per i test
- Test: `tests/unit/query/registry.test.ts`

**Interfaces:**
- Produces (in `types.ts`):

```ts
export interface ImageRef { normal: string; back?: string }           // small = normal.replace('/normal/','/small/')
export interface IndexedPrinting {
  id: string; set: string; cn: string; lang: string; rarityRank: number; // common0 uncommon1 rare2 mythic3 special4 bonus5
  year: number; released: string; artistNorm: string | null;
  eur: number | null; usd: number | null; image: ImageRef | null;
  promo: boolean; digital: boolean; highres: boolean;
}
export interface Localized { lang: string; name: string; nameNorm: string; typeNorm: string; textNorm: string; typeLine: string | null; text: string | null }
export interface CardFace { name: string; nameNorm: string; manaCost: string; typeLine: string; typeNorm: string; text: string; textNorm: string }
export interface IndexedCard {
  oracleId: string; name: string; nameNorm: string; faces: CardFace[];  // sempre ≥1 faccia
  typeNorm: string; textNorm: string;                                   // tutte le facce unite da '\n'
  manaCost: string; manaSymbols: Record<string, number>;               // {R:2, '1':1, 'G/U':1}
  cmc: number; colorMask: number; identityMask: number;
  power: number | null; toughness: number | null; loyalty: number | null;   // '*' → 0, assente → null
  powerRaw: string | null; toughnessRaw: string | null;
  keywordsNorm: string[]; legalities: Record<string, string>;
  layout: string; reserved: boolean; isExtra: boolean; edhrecRank: number | null;
  localized: Localized[]; printings: IndexedPrinting[]; preferred: number;  // indice in printings
}
export type Predicate = (card: IndexedCard, p?: IndexedPrinting) => boolean;
export type CompileOutput = Predicate | { warning: string };
export interface OperatorDef { keys: string[]; compile(op: Op, value: Value): CompileOutput }
```

- **Regola sul parametro `p` del `Predicate`.** Gli operatori a livello di stampa (`s`, `r`, `a`, `year`, `lang`, `eur`, `usd`):
  - se ricevono `p`, valutano quella stampa;
  - altrimenti restituiscono true se **almeno una** stampa corrisponde.

  Gli operatori a livello di carta ignorano `p`.
- Produces:
  - `registerOperator(def: OperatorDef): void`
  - `findOperator(key: string): OperatorDef | undefined` (non distingue maiuscole/minuscole)
  - `knownKeys(): string[]`
  - `suggestKey(key: string, known: string[]): string | null` (distanza ≤ 2, la più vicina)
- Produces (per i test): `makeCard(partial: Partial<IndexedCard>): IndexedCard` in `tests/unit/query/fixtures.ts`, con valori di default coerenti.

- [ ] **Step 1: test che falliscono.**
  - `findOperator('T')` restituisce l'operatore registrato con `keys:['t','type']`.
  - `suggestKey('tpye', knownKeys())` vale `'type'`; `suggestKey('zzzz', …)` vale `null`.
- [ ] **Step 2:** `pnpm test registry`. Atteso: FAIL.
- [ ] **Step 3:** implementa con una `Map` dalle chiavi agli operatori; Levenshtein con programmazione dinamica classica.
- [ ] **Step 4:** `pnpm test registry`. Atteso: PASS.
- [ ] **Step 5:** commit `feat(query): tipi indice e registro operatori`.

### Task 6: Operatori di testo

**Files:**
- Create: `src/lib/query/operators/text.ts`
- Test: `tests/unit/query/op-text.test.ts`

**Interfaces:**
- Consumes: `OperatorDef`, `normalize`, `IndexedCard`, `Localized`
- Produces: operatori registrati per `name` (chiave interna `__name`, usata dai termini con `key: null`), `__exact`, `t`/`type`, `o`/`oracle`, `k`/`keyword`, `a`/`artist`; più `export function nameMatchLang(card: IndexedCard, termNorm: string): string | null`.

- [ ] **Step 1: test che falliscono**, con `makeCard`:
  - **nome:** `'bolt'` trova "Lightning Bolt"; `'fulmine'` trova la carta con `localized:[{lang:'it', nameNorm:'fulmine'}]`; `'稲妻'` trova `localized` ja; `nameMatchLang(card,'fulmine') === 'it'`, per un nome inglese vale `'en'`.
  - **multi-faccia:** `'fire'` trova "Fire // Ice"; `o:"draw a card"` trova una carta che lo ha solo sulla seconda faccia.
  - **esatto:** `!"lightning bolt"` trova solo il nome completo; vale anche per il nome di una singola faccia e per un nome localizzato completo.
  - **`o:` con `~`:** `o:"~ deals 3"` trova "Lightning Bolt" con testo "Lightning Bolt deals 3 damage…" (la `~` diventa il nome normalizzato della faccia).
  - **`o:` regex:** `o:/^\{t\}: add/` trova un testo multilinea. Una regex di 201 caratteri restituisce `{ warning }`. Una regex non valida restituisce `{ warning }`.
  - **`o:` multilingua:** `o:"infligge 3"` trova il `textNorm` italiano.
  - **altro:** `t:goblin` sul tipo inglese o localizzato; `k:flying` corrispondenza esatta sulla parola chiave normalizzata; `a:"rebecca guay"` con `p` valuta solo quella stampa, senza `p` basta una stampa qualsiasi.
- [ ] **Step 2:** `pnpm test op-text`. Atteso: FAIL.
- [ ] **Step 3:** implementa.
  - Le sottostringhe usano `includes`.
  - Le regex si compilano con `RE2JS.compile(raw, RE2JS.CASE_INSENSITIVE | RE2JS.MULTILINE)` sul testo **normalizzato**.
  - `:` e `=` si comportano allo stesso modo; `!=` è la negazione. Gli altri operatori restituiscono `{ warning: 'Operatore non valido per <chiave>' }`.
- [ ] **Step 4:** `pnpm test op-text`. Atteso: PASS.
- [ ] **Step 5:** commit `feat(query): operatori di testo, multilingua, regex RE2`.

### Task 7: Operatori numerici, di stampa, legalità e `is:`

**Files:**
- Create: `src/lib/query/operators/numeric.ts`, `printing.ts`, `legality.ts`, `is.ts`
- Test: `tests/unit/query/op-numeric.test.ts`, `op-printing.test.ts`, `op-legality.test.ts`, `op-is.test.ts`

**Interfaces:**
- Consumes: `OperatorDef`, `matchColor`, `parseColorValue`
- Produces: operatori registrati per `c`/`color`, `id`/`identity`, `mv`/`cmc`/`manavalue`, `m`/`mana`, `pow`/`power`, `tou`/`toughness`, `loy`/`loyalty`, `r`/`rarity`, `s`/`set`/`e`/`edition`, `year`, `lang`, `eur`, `usd`, `f`/`format`/`legal`, `banned`, `restricted`, `is`.

- [ ] **Step 1: test che falliscono.** Un caso positivo e uno negativo per ciascuno, più:
  - `mv:even` e `mv:odd`;
  - `pow>=3` con `powerRaw:'*'` (vale 0) → false;
  - `m:rr` e `m:{R}{R}` richiedono `manaSymbols.R >= 2`; `m:{G/U}` funziona;
  - `r>=rare` con stampe `[common, mythic]` → true; con `p` = la common → false;
  - `s:MH3` non distingue le maiuscole;
  - `lang:any` → sempre true; `lang:it` → almeno una stampa `it`;
  - `eur<1` usa la stampa più economica non nulla senza `p`, e quella stampa con `p`; una carta senza prezzi → false;
  - `f:modern` vale per legal e restricted; `banned:legacy`, `restricted:vintage`;
  - `is:commander`: carta leggendaria e creatura, oppure testo che contiene "can be your commander";
  - `is:dfc`: layout `transform`, `modal_dfc`, `meld`, `flip`; `is:mdfc`, `is:split`, `is:adventure`;
  - `is:permanent`: nessun tipo instant o sorcery; `is:spell`: non una terra;
  - `is:vanilla`: creatura senza testo; `is:reserved`;
  - `is:boh` → `{ warning }`;
  - un valore numerico non valido (`mv:abc`) → `{ warning }`.
- [ ] **Step 2:** `pnpm test op-`. Atteso: FAIL nei file nuovi.
- [ ] **Step 3:** implementa. `c` usa `defaultColon '>='`, `id` usa `'<='`. `year` confronta `p.year`. `r` accetta nomi e iniziali (`c`, `u`, `r`, `m`, `s`, `b`).
- [ ] **Step 4:** `pnpm test op-`. Atteso: PASS.
- [ ] **Step 5:** commit `feat(query): operatori numerici, stampa, legalità, is`.

### Task 8: Compilazione della query

**Files:**
- Create: `src/lib/query/compile.ts`
- Test: `tests/unit/query/compile.test.ts`

**Interfaces:**
- Consumes: `Node`, `findOperator`, `knownKeys`, `suggestKey`
- Produces:

```ts
export type OrderKey = 'name'|'mv'|'released'|'edhrec'|'rarity'|'color'|'power'|'toughness'|'set'|'eur'|'usd';
export interface Warning { message: string; start: number; end: number }
export interface CompiledQuery {
  predicate: Predicate;          // include già il filtro extras
  order: OrderKey; dir: 'asc' | 'desc'; unique: 'cards' | 'prints'; includeExtras: boolean;
  nameTerms: string[];           // valori normalizzati dei termini con key null non negati
  isEmpty: boolean;              // ast null
}
export function compileQuery(ast: Node | null): { query: CompiledQuery; warnings: Warning[] };
```

- [ ] **Step 1: test che falliscono.**
  - **Logica:** `and`, `or` e `not` si combinano correttamente.
  - **Modificatori:** `order:mv dir:desc unique:prints include:extras` imposta le opzioni e non filtra nulla.
  - **Chiave sconosciuta:** `tpye:elf` dà un warning il cui messaggio contiene `type`; il termine viene ignorato, cioè vale true dentro un `and`.
  - **Valore non valido:** `order:boh` dà un warning e l'ordinamento resta `name`.
  - **Extras:** le carte con `isExtra: true` sono escluse se non c'è `include:extras`.
  - **Query vuota:** con ast null, `isEmpty: true`.
  - **Solo negazione:** `-t:land` su `[terra, creatura]` restituisce solo la creatura.
  - **Termini nome:** `nameTerms` per `bolt -fire` vale `['bolt']`.
- [ ] **Step 2:** `pnpm test compile`. Atteso: FAIL.
- [ ] **Step 3:** implementa con una visita ricorsiva dell'AST.
  - Un termine ignorato restituisce un predicato neutro: `true` dentro `and`, `false` dentro `or`. Il nodo padre passa il valore neutro al figlio.
  - I warning portano lo `span` del termine.
- [ ] **Step 4:** `pnpm test compile`. Atteso: PASS.
- [ ] **Step 5:** commit `feat(query): compilazione AST in predicato con warning`.

---

## Milestone C — Database e import

### Task 9: Schema del database e migrazioni

**Files:**
- Create: `src/lib/server/db/schema.ts`, `src/lib/server/db/client.ts`, `drizzle.config.ts`, migrazioni generate, `src/lib/server/db/migrations/0001_partitions.sql` (scritta a mano)
- Create: `tests/int/setup.ts` (testcontainers Postgres 17 + migrazioni)
- Test: `tests/int/schema.test.ts`

**Interfaces:**
- Produces:
  - tabelle Drizzle `oracleCards`, `printings`, `sets`, `rulings`, `priceSnapshots`, `importRuns`, con le colonne della specifica §5 e `image_uris` secondo la deviazione 2;
  - tipi `OracleCardRow`/`NewOracleCard`, `PrintingRow`/`NewPrinting`, ecc. (`$inferSelect`/`$inferInsert`);
  - `createDb(url: string): { db: PostgresJsDatabase; sql: postgres.Sql }`;
  - `withTestDb(fn: (ctx) => Promise<void>)` in `tests/int/setup.ts`.
- **Vincoli:**
  - `price_snapshots` ha PK `(printing_id, date)` ed è `PARTITION BY RANGE (date)`, con migrazione SQL manuale perché drizzle-kit non genera tabelle partizionate. Nessuna FK verso `printings`.
  - Le altre FK: `printings.oracle_id` → `oracle_cards`, `rulings.oracle_id` → `oracle_cards`.
  - Indice unico su `printings (set_code, collector_number, lang)`.

- [ ] **Step 1: test che falliscono.**
  - Dopo le migrazioni esistono tutte le tabelle.
  - Un `INSERT` in `price_snapshots` senza una partizione per quella data fallisce. Dopo `CREATE TABLE … PARTITION OF` riesce.
  - Un duplicato `(set_code, collector_number, lang)` viola il vincolo unico.
- [ ] **Step 2:** `pnpm test:int schema`. Atteso: FAIL.
- [ ] **Step 3:** scrivi lo schema, esegui `pnpm db:generate`, aggiungi la migrazione SQL manuale.
- [ ] **Step 4:** `pnpm test:int schema`. Atteso: PASS.
- [ ] **Step 5:** commit `feat(db): schema Drizzle e price_snapshots partizionata`.

### Task 10: Client Scryfall, mapping e fixture

**Files:**
- Create: `src/lib/server/scryfall/client.ts`, `src/lib/server/scryfall/map.ts`, `scripts/fixtures.ts`
- Create (generati dallo script e committati): `tests/fixtures/mini/{bulk-data.json, oracle_cards.json, all_cards.json, rulings.json, sets.json}`, `tests/fixtures/bench-2000.json`
- Test: `tests/unit/scryfall/map.test.ts`, `tests/unit/scryfall/client.test.ts`

**Interfaces:**
- Produces:

```ts
export interface BulkMeta { type: 'oracle_cards'|'all_cards'|'rulings'; download_uri: string; updated_at: string }
export interface ScryfallSource {
  getBulkMeta(): Promise<BulkMeta[]>;
  download(uri: string, destPath: string): Promise<void>;
  getSets(): Promise<unknown[]>;
}
export function createScryfallSource(opts: { contact: string; version: string; fetchImpl?: typeof fetch; minIntervalMs?: number }): ScryfallSource;
// map.ts — funzioni pure
export function mapOracle(json: any): NewOracleCard;
export function mapPrinting(json: any): NewPrinting;
export function mapPriceSnapshot(json: any, date: string): NewPriceSnapshot | null;  // null se tutti i prezzi sono nulli
export function mapSet(json: any): NewSet;
export function mapRuling(json: any): NewRuling;
```

- [ ] **Step 1:** scrivi `scripts/fixtures.ts`, che usa `createScryfallSource` per le intestazioni e il ritmo delle richieste.
  - **`mini`:** usa `/cards/named?exact=` per i 50 nomi elencati in testa allo script. Devono comprendere almeno:
    - Lightning Bolt, Fire // Ice, Delver of Secrets, Bonecrusher Giant, Sol Ring, Atraxa, Praetors' Voice, Baleful Strix, Ornithopter, Black Lotus, un token e una terra base;
    - 5 carte stampate in italiano, giapponese o coreano.

    Poi `/cards/search?q=oracleid:<id>&unique=prints&include_multilingual=true` per le stampe e `/cards/<id>/rulings` per i ruling. Scrive i file in formato bulk.
  - **`bench`:** le prime 2.000 carte di `/cards/search?q=game:paper&order=name`, cioè 12 pagine.

  Esegui `SCRYFALL_CONTACT=… pnpm tsx scripts/fixtures.ts mini bench` e committa i file. Atteso: `oracle_cards.json` ha 50 voci.
- [ ] **Step 2: test che falliscono.**
  - **`mapOracle`** su Fire // Ice: `name` `"Fire // Ice"`, `card_faces` popolato, `mana_cost` null.
  - **`mapPrinting`:**
    - per una stampa italiana `printed_name` è valorizzato;
    - per una carta bifronte `image_uris` ha 2 elementi, per una carta normale 1;
    - `cardmarket_id` arriva da `cardmarket_id`.
  - **`mapPriceSnapshot`** restituisce null se tutti i prezzi sono nulli e converte le stringhe in numeri.
  - **Client, con un `fetchImpl` finto:** ogni richiesta ha `User-Agent` e `Accept` corretti; due chiamate consecutive sono distanziate di almeno `minIntervalMs`, 100 di default; una risposta 503 viene ritentata 3 volte con backoff, poi l'errore passa al chiamante.
- [ ] **Step 3:** `pnpm test scryfall`. Atteso: FAIL.
- [ ] **Step 4:** implementa. `download` scrive su file con `Readable.fromWeb(res.body).pipe(createWriteStream(dest))`.
- [ ] **Step 5:** `pnpm test scryfall`. Atteso: PASS.
- [ ] **Step 6:** commit `feat(scryfall): client, mapping e fixture`.

### Task 11: Pipeline di import e worker

**Files:**
- Create: `src/lib/server/import/run-import.ts`, `staging.ts`, `partitions.ts`, `worker/import.ts`
- Test: `tests/int/import.test.ts`

**Interfaces:**
- Consumes: `ScryfallSource`, funzioni `map*`, `createDb`
- Produces:

```ts
export type ImportStatus = 'succeeded' | 'failed' | 'skipped';
export interface ImportResult { status: ImportStatus; counts?: Record<string, number>; error?: string }
export function runImport(deps: { db; sql; source: ScryfallSource; tmpDir: string; today: string /* YYYY-MM-DD UTC */; healthcheckUrl?: string; fetchImpl?: typeof fetch }): Promise<ImportResult>;
export function ensureMonthPartitions(sql, today: string): Promise<void>;  // mese corrente e successivo
```

- `worker/import.ts`:
  - legge le variabili d'ambiente;
  - esce con codice 1 se manca `SCRYFALL_CONTACT`;
  - esegue `runImport` ed esce con codice 0 se l'esito è `succeeded` o `skipped`, 1 altrimenti.
- Script pnpm `seed:fixtures` (`scripts/seed-fixtures.ts`): esegue `runImport` su `DATABASE_URL` con una source finta che serve `tests/fixtures/mini`. Lo usano lo sviluppo locale e i Task 18 e 21.

- [ ] **Step 1: test d'integrazione che falliscono**, con una `ScryfallSource` finta che serve `tests/fixtures/mini`.
  - **Primo import:** `succeeded`, 50 righe in `oracle_cards`, stampe e ruling presenti, una riga per stampa con prezzo in `price_snapshots` per `today`, una riga `import_runs` con stato `succeeded`.
  - **Secondo import con lo stesso `updated_at`:** `skipped`, nessuna scrittura.
  - **Secondo import con `updated_at` nuovo e lo stesso `today`:** `succeeded`, nessun duplicato negli snapshot.
  - **Controllo di sanità:** un bulk con 40 carte dopo uno da 50 dà `failed`. Le tabelle restano a 50 e `import_runs.error` contiene "sanità".
  - **NOTIFY:** un client in `LISTEN cards_updated` riceve la notifica solo negli import riusciti.
  - **Eccezione a metà:** se la source finta lancia durante `download`, l'esito è `failed`, i dati sono intatti e le tabelle staging sono state rimosse.
  - **Healthcheck:** con `healthcheckUrl` impostato, il `fetchImpl` finto riceve un GET solo per gli esiti `succeeded` e `skipped`.
- [ ] **Step 2:** `pnpm test:int import`. Atteso: FAIL.
- [ ] **Step 3:** implementa seguendo la specifica §4.2, con la deviazione 1.
  - Le staging sono `CREATE UNLOGGED TABLE x_staging (LIKE x INCLUDING DEFAULTS)`.
  - I file si leggono in streaming con `stream-json` `StreamArray` e si inseriscono a lotti da 1.000.
  - Lo scambio è un'unica transazione: `DELETE` su rulings, printings e oracle_cards, poi `INSERT … SELECT` su oracle_cards, printings e rulings, poi `INSERT` degli snapshot `ON CONFLICT DO NOTHING`. `NOTIFY cards_updated` si esegue dentro la stessa transazione, così parte solo al commit.
  - I set vengono sostituiti nella stessa transazione.
- [ ] **Step 4:** `pnpm test:int import`. Atteso: PASS.
- [ ] **Step 5:** commit `feat(import): pipeline giornaliera con staging, sanità, snapshot prezzi`.

---

## Milestone D — Indice e ricerca

### Task 12: Costruzione dell'indice

**Files:**
- Create: `src/lib/server/index/build.ts`, `src/lib/server/index/trigrams.ts`
- Test: `tests/unit/index/build.test.ts`, `tests/unit/index/trigrams.test.ts`

**Interfaces:**
- Consumes: `OracleCardRow`, `PrintingRow`, l'ultimo snapshot prezzi per stampa, `normalize`, `maskFromLetters`
- Produces:

```ts
export interface SearchIndex { cards: IndexedCard[]; byOracleId: Map<string, IndexedCard>; trigrams: TrigramIndex; builtAt: Date }
export function buildIndex(oracles: OracleCardRow[], printings: PrintingRow[], prices: Map<string, { eur: number|null; usd: number|null }>): SearchIndex;
export function loadIndex(db): Promise<SearchIndex>;   // SELECT delle sole colonne tipizzate, mai `data`;
                                                        // prezzi solo da price_snapshots WHERE date = (SELECT max(date) …)
export interface TrigramIndex { similar(queryNorm: string, limit: number, minSim: number): string[] }
export function buildTrigrams(names: string[]): TrigramIndex;   // nomi latini, unici
```

- [ ] **Step 1: test che falliscono**, con righe costruite dalle fixture mini attraverso `map*`.
  - **Fire // Ice:** due `faces`, `textNorm` contiene il testo di entrambe.
  - **Carta italiana:** `localized` contiene `it` con `nameNorm` normalizzato e un solo elemento per lingua.
  - **`preferred`:** punta a una stampa `en`, non promo, non digitale, `highres`, la più recente. Se non esiste, alla più recente in assoluto.
  - **Extras:** `isExtra` è true per i layout `token`, `double_faced_token`, `emblem`, `art_series`, `vanguard`, `planar`, `scheme`.
  - **`manaSymbols`:** per `{2}{R}{R}` vale `{ '2': 1, R: 2 }`.
  - **Normalizzazione:** `'ÀRIA'` e `"l’Ira"` producono gli stessi `nameNorm` degli input normalizzati.
  - **Trigrammi:** `similar('lightnin bolt', 5, 0.3)` contiene "Lightning Bolt"; `similar('qqqq', 5, 0.3)` è vuoto.
- [ ] **Step 2:** `pnpm test index`. Atteso: FAIL.
- [ ] **Step 3:** implementa.
  - La stampa da mostrare tiene conto anche dei campi dell'eventuale `printed_*` localizzato.
  - Similarità a trigrammi: Jaccard sugli insiemi di trigrammi con padding `'  '`.
  - Candidati: dall'indice invertito trigramma → nomi.
- [ ] **Step 4:** `pnpm test index`. Atteso: PASS.
- [ ] **Step 5:** commit `feat(index): costruzione indice in memoria e trigrammi`.

### Task 13: Esecuzione della ricerca, cache, autocompletamento e holder dell'indice

**Files:**
- Create: `src/lib/server/search/search.ts`, `cache.ts`, `autocomplete.ts`, `src/lib/server/index/holder.ts`
- Test: `tests/unit/search/search.test.ts`, `tests/unit/search/autocomplete.test.ts`, `tests/int/holder.test.ts`

**Interfaces:**
- Consumes: `parse`, `compileQuery`, `SearchIndex`, `nameMatchLang`
- Produces:

```ts
export interface ResultItem {
  oracleId: string; printingId: string; name: string; displayName: string; lang: string;
  manaCost: string; typeLine: string; power: string | null; toughness: string | null;
  set: string; cn: string; image: ImageRef | null; eur: number | null; usd: number | null;
}
export type SearchResponse =
  | { ok: true; total: number; page: number; hasMore: boolean; tookMs: number; warnings: Warning[]; results: ResultItem[]; suggestions: string[] }
  | { ok: false; error: ParseError };
export function search(index: SearchIndex, q: string, opts: { page: number }): SearchResponse;
export function autocomplete(index: SearchIndex, q: string, limit?: number): { name: string; lang: string }[];  // default 10
// holder.ts
export function getIndex(): SearchIndex | null;          // null = in caricamento
export function startIndexHolder(db, sql): Promise<void>; // primo caricamento + LISTEN cards_updated
```

- **Regole di `search`:**
  - Con `isEmpty` restituisce `{ ok: true, total: 0, results: [] }`, senza warning e senza suggerimenti.
  - La pagina è 1-based e una pagina oltre la fine dà `results: []` e `hasMore: false`.
  - **`displayName` e `lang`:** se un `nameTerms` corrisponde tramite `nameMatchLang` a una lingua ≠ `en` e la carta ha una stampa in quella lingua, mostra quella stampa. Altrimenti mostra `preferred`.
  - **`unique:prints`:** espande le stampe per cui `predicate(card, p)` è vero, una riga per stampa.
  - **Ordinamenti:**
    - `name` per nome inglese;
    - `released` per la data della stampa mostrata;
    - `edhrec` con i null in fondo;
    - `color` per maschera e poi nome;
    - `set` per data di uscita del set e numero di collezione;
    - `eur`/`usd` con i null in fondo.

    A parità di valore si ordina sempre per nome.
  - **`suggestions`:** valorizzate solo se `total === 0`, la query contiene solo termini nome e il testo non è CJK.
  - **Cache:** un LRU di 1.000 voci con chiave `q.trim()` + `page`, svuotato quando cambia l'indice (identità di `SearchIndex`).
- **Holder:**
  - costruisce il nuovo indice con `loadIndex` e poi sostituisce il riferimento;
  - finché il primo caricamento non è finito, `getIndex()` restituisce `null`;
  - se il database è vuoto l'indice esiste con 0 carte, ma `getIndex()` restituisce comunque `null` (Review Focus 5).

- [ ] **Step 1: test che falliscono**, con l'indice delle fixture mini.
  - `search(idx,'t:creature c:r',{page:1})` è ordinato per nome e restituisce `tookMs` numerico.
  - Con `fulmine`, il primo risultato ha `lang: 'it'` e `displayName: 'Fulmine'`.
  - Con `lightnin bolt`, `total: 0` e `suggestions` contiene "Lightning Bolt".
  - Con `(t:elf`, `ok: false`.
  - Con `''`, `total: 0`.
  - Con `order:mv`, tutte le carte non extra ordinate per mv.
  - Con `-t:land`, nessuna terra.
  - Con `page: 9999`, risultati vuoti e `hasMore: false`.
  - Con `s:<set> unique:prints`, una riga per stampa di quel set.
  - **Cache:** una seconda chiamata identica restituisce lo stesso oggetto `results` (cache hit).
  - **Autocompletamento:** `autocomplete(idx,'fulm')` restituisce `[{ name: 'Fulmine', lang: 'it' }, …]`; i risultati che iniziano con la query vengono prima di quelli che la contengono.
  - **Holder (test d'integrazione):**
    - prima di qualsiasi import, `getIndex()` è null;
    - dopo `runImport` sulle fixture e la `NOTIFY`, entro 5 secondi `getIndex()` contiene 50 carte;
    - un secondo import produce un nuovo oggetto, diverso dal precedente.
- [ ] **Step 2:** `pnpm test search autocomplete && pnpm test:int holder`. Atteso: FAIL.
- [ ] **Step 3:** implementa.
- [ ] **Step 4:** stessi comandi. Atteso: PASS.
- [ ] **Step 5:** commit `feat(search): esecuzione, ordinamenti, cache, autocomplete, reload indice`.

### Task 14: Suite di compatibilità e benchmark

**Files:**
- Create: `tests/compat/queries.txt`, `scripts/compat.ts`, `tests/compat/compat.test.ts`, `tests/bench/search.bench.test.ts`, `.github/workflows/nightly-compat.yml`

**Interfaces:**
- Consumes: `search`, `loadIndex`, `buildIndex`, `createScryfallSource`

- [ ] **Step 1:** scrivi `queries.txt` con 100 query, una per riga.
  - Ogni operatore della §6.2 compare almeno 3 volte.
  - Ci sono almeno 10 combinazioni con `or`, parentesi e negazione.
  - Su Scryfall ogni query deve restituire al massimo 525 carte.
- [ ] **Step 2:** scrivi `scripts/compat.ts`.
  - Per ogni query interroga `/cards/search?q=<q>&unique=cards` seguendo tutte le pagine `next_page`, con almeno 100 ms tra le richieste.
  - Scrive `tests/compat/fixtures/<n>.json` con gli `oracle_id` trovati.
  - Script pnpm: `compat:refresh`.
- [ ] **Step 3:** scrivi `compat.test.ts`.
  - Si salta se non è impostato `COMPAT_DATABASE_URL`.
  - Altrimenti esegue `loadIndex`, lancia ogni query e confronta gli insiemi di `oracle_id`.
  - Stampa le differenze per query e fallisce se meno del 95% delle query coincide.
- [ ] **Step 4:** scrivi il benchmark.
  - Costruisce un indice di 32.000 carte replicando `bench-2000.json` 16 volte, con `oracleId` univoci e un suffisso `" #k"` aggiunto ai nomi.
  - Esegue 50 query rappresentative, 20 ripetizioni ciascuna e cache disattivata, e calcola il p95.
  - Assert: `p95 < 20`.
  - Esegui `pnpm test bench`. Atteso: PASS. Se fallisce, profila e ottimizza prima del commit.
- [ ] **Step 5:** scrivi `nightly-compat.yml`: alle 05:00 UTC Postgres come servizio, `runImport` con la source vera, `compat:refresh`, poi `compat.test.ts` con `COMPAT_DATABASE_URL`.
- [ ] **Step 6:** esegui localmente un import completo e `pnpm compat:refresh`, poi `COMPAT_DATABASE_URL=$DATABASE_URL pnpm test compat`. Atteso: ≥ 95%. Se non ci arrivi, correggi gli operatori: le differenze stampate indicano quali.
- [ ] **Step 7:** commit `test: suite compatibilità Scryfall e benchmark p95`.

---

## Milestone E — Server, pagine e interfaccia

### Task 15: API JSON e rate limit

**Files:**
- Create: `src/lib/server/rate-limit.ts`, `src/hooks.server.ts`, `src/routes/api/search/+server.ts`, `src/routes/api/cards/[id]/+server.ts`, `src/routes/api/autocomplete/+server.ts`, `src/lib/server/pages/card.ts`
- Test: `tests/unit/rate-limit.test.ts`, `tests/int/api.test.ts`

**Interfaces:**
- Consumes: `getIndex`, `search`, `autocomplete`, `startIndexHolder`
- Produces:

```ts
export function createRateLimiter(o: { limit: number; windowMs: number }): { check(ip: string, now: number): { ok: boolean; retryAfterS: number } };
export function getCardDetail(db, index: SearchIndex, oracleId: string): Promise<CardDetail | null>;
// CardDetail = IndexedCard essenziale + printings completi + rulings[{ publishedAt, comment }] + prezzi correnti per stampa
```

- **Hook server:**
  - all'avvio esegue `startIndexHolder`;
  - per `/api/*` applica il rate limit (120 al minuto) usando `event.getClientAddress()`, oppure l'intestazione `CF-Connecting-IP` se presente.
- **`GET /api/search?q=&page=`:**
  - `page` non numerico o minore di 1 diventa 1;
  - un errore di sintassi dà `400 { error }`;
  - indice null dà `503 { error: { message: 'Dati in caricamento' } }`.

- [ ] **Step 1: test che falliscono.**
  - **Rate limiter:** la 121ª richiesta nella stessa finestra dà `ok: false` e `retryAfterS > 0`; dopo 60 secondi è di nuovo `ok`.
  - **API**, sul server di test con le fixture:
    - una ricerca valida dà 200 con la forma della specifica §7.2;
    - `page=abc` restituisce `page: 1`;
    - `q=(t:elf` dà 400 con `start`;
    - indice non pronto dà 503;
    - `/api/cards/<id>` dà 200 con i ruling, un id inesistente dà 404;
    - `/api/autocomplete?q=fulm` restituisce al massimo 10 elementi.
- [ ] **Step 2:** `pnpm test rate-limit && pnpm test:int api`. Atteso: FAIL.
- [ ] **Step 3:** implementa.
- [ ] **Step 4:** stessi comandi. Atteso: PASS.
- [ ] **Step 5:** commit `feat(api): search, cards, autocomplete con rate limit`.

### Task 16: Layout, i18n, tema e accento adattivo

**Files:**
- Create: `src/lib/ui/accent.ts`, `src/lib/ui/Footer.svelte`, `src/routes/+layout.svelte`, `src/routes/+page.server.ts` (redirect), `src/app.css` (token del tema), `messages/it.json`, `messages/en.json`
- Test: `tests/unit/ui/accent.test.ts`, `tests/unit/ui/redirect.test.ts`

**Interfaces:**
- Consumes: `Node` (AST), `parseColorValue`
- Produces:

```ts
export type AccentKey = 'neutral'|'w'|'u'|'b'|'r'|'g'|'wu'|'ub'|'br'|'rg'|'gw'|'wb'|'ur'|'bg'|'rw'|'gu'|'gold'|'colorless';
export const ACCENTS: Record<AccentKey, string>;    // esadecimali copiati dalla specifica §8.4
export function accentFor(ast: Node | null): AccentKey;
export function pickLocale(acceptLanguage: string | null): 'it' | 'en';
```

- **Tema:**
  - variabili CSS `--bg`, `--surface`, `--border`, `--text`, `--text-2`, `--accent` e `--accent-ink`, cioè la variante scura dell'accento per il testo sulle superfici d'accento;
  - transizione di `--accent` in 200 ms, disattivata con `prefers-reduced-motion`.
- I testi del footer sono in `messages/*.json`.

- [ ] **Step 1: test che falliscono.**
  - **`accentFor`:**
    - `null` → neutral;
    - `c:r` → r; `c:ub` → ub; `id:azorius` → wu; `c:rgw` → gold; `c:m` → gold; `c:c` → colorless;
    - `c:r c:r` → r; `c:r or c:u` → neutral; `-c:r` → neutral; `t:elf c:g` → g.
  - **Contrasto:** ogni `ACCENTS[k]` ha un rapporto di contrasto ≥ 3:1 su `#141417`, calcolato con la formula WCAG dentro il test.
  - **`pickLocale`:** `'it-IT,it;q=0.9'` → it; `'de'` → en; `null` → en.
- [ ] **Step 2:** `pnpm test accent redirect`. Atteso: FAIL.
- [ ] **Step 3:** implementa.
  - `/` reindirizza con 302 a `/${pickLocale(...)}`.
  - Il layout ha header con logo e selettore lingua, slot per il contenuto e footer.
  - L'accento si imposta su `:root` dalla pagina di ricerca tramite un context store.
  - Se un colore della tabella non supera il test di contrasto, schiariscilo del minimo necessario e segnala la modifica nel messaggio di commit.
- [ ] **Step 4:** `pnpm test accent redirect && pnpm check`. Atteso: PASS.
- [ ] **Step 5:** commit `feat(ui): layout, i18n it/en, tema scuro, accento adattivo`.

### Task 17: Barra di ricerca e pallini mana

**Files:**
- Create: `src/lib/ui/SearchBar.svelte`, `src/lib/ui/ManaPips.svelte`, `src/lib/ui/ManaCost.svelte`, `src/lib/ui/highlight.ts`, `src/lib/ui/pips.ts`
- Test: `tests/unit/ui/highlight.test.ts`, `tests/unit/ui/pips.test.ts`

**Interfaces:**
- Consumes: `tokenize`, `parse`, `compileQuery` (solo per i warning, lato client), `/api/autocomplete`
- Produces:

```ts
export type HlSpan = { text: string; cls: 'key'|'op'|'color'|'num'|'str'|'regex'|'paren'|'kw'|'plain'|'error'|'warn' };
export function highlight(q: string): HlSpan[];                  // concatenazione dei text === q
export function togglePip(q: string, pip: 'w'|'u'|'b'|'r'|'g'|'c'|'m'): string;
export function activePips(q: string): Set<string>;
```

- **Componenti:**
  - `SearchBar` ha le prop `{ value: string; autofocus?: boolean }` e l'evento `onsubmit(q)`.
  - Il testo evidenziato sta in un livello sovrapposto e allineato sotto un `<input>` trasparente.
  - L'autocompletamento usa un debounce di 120 ms, al massimo 10 voci, e si naviga con `↑`/`↓`/`Enter`.
  - `ManaCost` mostra `{R}`, `{2}`, `{G/U}`, `{C}` come simboli SVG inline disegnati da noi, non presi da Scryfall.
- **Pallini mana:** `togglePip` aggiunge o rimuove la lettera nel primo termine `c:` della query, oppure aggiunge `c:<lettera>` in fondo. `c` e `m` sostituiscono i colori presenti nel termine `c:`.

- [ ] **Step 1: test che falliscono.**
  - `highlight('t:elf c:r mv>=3')` produce le classi key, op, plain, key, op, color, key, op, num.
  - `highlight('(t:elf')` contiene `error`.
  - `togglePip('t:elf','r') === 't:elf c:r'`; `togglePip('t:elf c:r','g') === 't:elf c:rg'`; `togglePip('t:elf c:rg','r') === 't:elf c:g'`; `togglePip('t:elf c:r','r') === 't:elf'`; `togglePip('c:rg','c') === 'c:c'`.
  - `activePips('c:rg')` contiene r e g.
- [ ] **Step 2:** `pnpm test highlight pips`. Atteso: FAIL.
- [ ] **Step 3:** implementa le funzioni e i componenti.
- [ ] **Step 4:** `pnpm test highlight pips && pnpm check`. Atteso: PASS.
- [ ] **Step 5:** commit `feat(ui): barra di ricerca con evidenziazione, autocomplete, pallini mana`.

### Task 18: Pagina risultati: vista divisa, griglia, testo, tastiera

**Files:**
- Create: `src/routes/[locale]/search/+page.server.ts`, `+page.svelte`, `src/lib/ui/ResultsSplit.svelte`, `ResultsGrid.svelte`, `ResultsText.svelte`, `CardPreview.svelte`, `src/lib/ui/keyboard.ts`
- Test: `tests/unit/ui/keyboard.test.ts`

**Interfaces:**
- Consumes: `search`, `getIndex`, `SearchBar`, `accentFor`
- Produces:

```ts
export type View = 'split' | 'grid' | 'text';
export type KeyAction = { type: 'focusSearch' } | { type: 'move'; delta: 1 | -1 } | { type: 'open' } | { type: 'cycleView' } | { type: 'page'; delta: 1 | -1 } | { type: 'none' };
export function keyToAction(e: { key: string; targetIsInput: boolean }): KeyAction;
```

- **`load`:**
  - riceve `q`, `page` e `view` dall'URL; `view` ha priorità, poi `localStorage` lato client, poi `split`;
  - con indice null mostra lo stato "Dati in caricamento";
  - un errore di sintassi mostra il messaggio sottolineato nella barra, e la pagina non dà errore.
- **Vista divisa:**
  - lista a sinistra con nome, `ManaCost`, P/T, tipo abbreviato e set; anteprima a destra (`CardPreview`) con immagine, testo, prezzi EUR/USD e legalità principali;
  - sotto 900 px una sola colonna, e toccare un risultato apre la pagina della carta;
  - la prima riga è selezionata di default.
- **Tastiera:** mappa della specifica §8.5. Nessuna azione da tastiera quando il focus è in un input, tranne `Esc`.

- [ ] **Step 1: test che falliscono.**
  - `keyToAction({ key: '/', targetIsInput: false })` dà `focusSearch`.
  - `j` e `ArrowDown` danno `move +1`; `k` e `ArrowUp` danno `move -1`.
  - `Enter` dà `open`; `v` dà `cycleView`.
  - `ArrowRight` dà `page +1`.
  - `j` con `targetIsInput: true` dà `none`.
- [ ] **Step 2:** `pnpm test keyboard`. Atteso: FAIL.
- [ ] **Step 3:** implementa la funzione e la pagina.
- [ ] **Step 4:** `pnpm test keyboard && pnpm check`. Atteso: PASS. Poi controllo manuale con `pnpm dev` e i dati delle fixture (`pnpm seed:fixtures`, script che esegue `runImport` con la source finta): la vista divisa, i tre tipi di vista e la tastiera funzionano.
- [ ] **Step 5:** commit `feat(ui): pagina risultati con vista divisa e navigazione da tastiera`.

### Task 19: Pagina carta e SEO

**Files:**
- Create: `src/routes/[locale]/card/[set]/[number]/[[lang]]/+page.server.ts`, `+page.svelte`, `src/lib/ui/seo.ts`
- Modify: `src/lib/server/pages/card.ts` (aggiunge la ricerca per set, numero e lingua)
- Test: `tests/int/card-page.test.ts`, `tests/unit/ui/seo.test.ts`

**Interfaces:**
- Produces:
  - `getCardByPrinting(db, index, set: string, cn: string, lang: string): Promise<CardDetail & { printing: IndexedPrinting } | null>`
  - `cardMeta(detail, locale): { title: string; description: string; ogImage: string | null; alternates: { it: string; en: string } }`
- **Contenuto della pagina** (specifica §7.1):
  - immagine con il pulsante per girare le carte bifronti;
  - nome e testo nella lingua della stampa, con il testo oracle inglese a fianco;
  - tabella delle stampe con prezzi;
  - legalità, ruling, artista;
  - link a Scryfall (`scryfall_uri` da `data`, letto solo qui), Cardmarket e CardTrader (ricerca per nome).
- Combinazione set/numero/lingua inesistente → 404.

- [ ] **Step 1: test che falliscono.**
  - `getCardByPrinting` con set, numero e `it` validi restituisce la stampa italiana; una combinazione inesistente restituisce null.
  - `cardMeta` ha un titolo come `"Fulmine — Grimorio"` per `it` e `alternates` con i due URL.
- [ ] **Step 2:** `pnpm test seo && pnpm test:int card-page`. Atteso: FAIL.
- [ ] **Step 3:** implementa la funzione e la pagina, con `<svelte:head>` per titolo, descrizione, Open Graph e `hreflang`.
- [ ] **Step 4:** stessi comandi più `pnpm check`. Atteso: PASS.
- [ ] **Step 5:** commit `feat(ui): pagina carta con stampe, ruling, SEO`.

### Task 20: Home, espansioni, guida alla sintassi, sitemap

**Files:**
- Create: `src/routes/[locale]/+page.svelte`, `src/routes/[locale]/sets/+page.server.ts`, `+page.svelte`, `src/routes/[locale]/sets/[code]/+page.server.ts`, `src/routes/[locale]/syntax/+page.svelte`, `src/routes/sitemap.xml/+server.ts`, `src/lib/server/pages/sets.ts`
- Test: `tests/int/sets.test.ts`, `tests/int/sitemap.test.ts`

**Interfaces:**
- Produces:
  - `listSetsByYear(db): Promise<{ year: number; sets: { code; name; setType; releasedAt; iconSvgUri; cardCount }[] }[]>`, con gli anni dal più recente
  - la sitemap contiene ogni carta (stampa preferita) e ogni set, in `/it` e `/en`
- **Home:** barra di ricerca in grande con autofocus, pallini mana, una carta casuale (scelta lato server tra le carte non extra a ogni richiesta) e 6 query d'esempio cliccabili, i cui testi stanno in `messages/*.json`.
- **`/sets/[code]`:** riusa la pagina dei risultati con `q = s:<code> order:set`; un codice inesistente dà 404.
- **Guida alla sintassi:** un esempio per ogni operatore della §6.2. I testi sono in `messages/*.json`.

- [ ] **Step 1: test che falliscono.**
  - `listSetsByYear` sulle fixture restituisce gli anni in ordine decrescente.
  - `GET /sitemap.xml` restituisce un XML valido con `<loc>` per `/it/card/...` e `/en/card/...`.
- [ ] **Step 2:** `pnpm test:int sets sitemap`. Atteso: FAIL.
- [ ] **Step 3:** implementa.
- [ ] **Step 4:** stessi comandi più `pnpm check`. Atteso: PASS.
- [ ] **Step 5:** commit `feat(ui): home, espansioni, guida sintassi, sitemap`.

### Task 21: Test end-to-end

**Files:**
- Create: `tests/e2e/search.spec.ts`, `tests/e2e/global-setup.ts` (Postgres con testcontainers + `seed:fixtures` + `pnpm build && node build`)

- [ ] **Step 1:** scrivi gli scenari della specifica §10:
  - dalla home digita `t:creature c:r` e premi Invio: compare la vista divisa;
  - premi `j` due volte: l'anteprima cambia carta;
  - premi `Enter`: si apre la pagina della carta;
  - con `Esc` torni ai risultati;
  - cerca `fulmine`: il primo risultato mostra il nome italiano;
  - digita `(t:elf`: compare il messaggio d'errore e la barra è sottolineata;
  - cambia lingua da IT a EN: l'URL passa a `/en/…` e i testi cambiano;
  - con `c:c` la barra ha l'accento argento, verificato con il valore calcolato di `--accent`;
  - il footer contiene "Scryfall" e "Fan Content Policy".
- [ ] **Step 2:** `pnpm test:e2e`. Atteso: PASS. Se fallisce, correggi il codice dell'applicazione, non il test, a meno che il test non contraddica la specifica.
- [ ] **Step 3:** commit `test(e2e): scenari principali di ricerca e navigazione`.

---

## Milestone F — Deploy

### Task 22: Container, CI e deploy

**Files:**
- Create: `deploy/Dockerfile` (multi-stage: build pnpm → runtime `node:24-slim`, stessa immagine per app e worker), `deploy/docker-compose.prod.yml`, `deploy/Caddyfile`, `deploy/crontab`, `deploy/backup.sh`, `.github/workflows/ci.yml`, `.github/workflows/deploy.yml`, `docs/deploy.md`

**Servizi:**
- **`app`:** esegue `node build`. Le migrazioni Drizzle girano all'avvio, prima dell'ascolto.
- **`worker`:**
  - `supercronic /app/deploy/crontab`, con `0 4 * * * pnpm tsx worker/import.ts` e `30 3 * * * /app/deploy/backup.sh`;
  - `backup.sh` esegue `pg_dump` compresso su S3, tramite `aws s3 cp` con un endpoint configurabile, e cancella i backup più vecchi di 14 giorni.
- **`postgres`:** `postgres:17` con un volume.
- **`caddy`:** reverse proxy verso `app:3000` sul dominio di `SITE_DOMAIN`. Gli IP reali arrivano da Cloudflare tramite `CF-Connecting-IP`, già gestito nel Task 15.

**CI:**
- `ci.yml`, su ogni push: `pnpm install --frozen-lockfile`, `lint`, `check`, `test`, `test:int`, poi `test:e2e` solo sulle pull request.
- `deploy.yml`, su `main` dopo la CI verde:
  - `docker build`, push su `ghcr.io/<owner>/grimorio:<sha>` e `:latest`;
  - via SSH sul VPS, con i segreti `DEPLOY_HOST`, `DEPLOY_USER` e `DEPLOY_KEY`: `docker compose -f deploy/docker-compose.prod.yml pull && … up -d`.

- [ ] **Step 1:** scrivi i file.
- [ ] **Step 2:** verifica locale.
  - `docker compose -f deploy/docker-compose.prod.yml up -d --build` con un `.env` locale. Atteso: `curl -s localhost/en` risponde 200 tramite Caddy.
  - `docker compose … exec worker pnpm tsx worker/import.ts` termina con exit 0. Il primo import completo richiede qualche minuto.
  - Una ricerca su `/api/search?q=t:goblin` restituisce risultati reali.
- [ ] **Step 3:** scrivi `docs/deploy.md`, con i passi per creare il VPS, il DNS su Cloudflare, i segreti GitHub, il check su healthchecks.io e il ripristino da backup.
- [ ] **Step 4:** commit `chore(deploy): Docker, Caddy, cron, backup, CI e deploy`.

---

## Copertura della specifica

| Specifica | Task |
|---|---|
| §3 struttura | 1 e mappa dei file |
| §4 import | 10, 11, 22 (cron) |
| §5 database | 9 |
| §6.1 parser | 3 |
| §6.2 operatori | 5, 6, 7, 8 |
| §6.3 colori | 4, 7 |
| §6.4 indice e ricarica | 12, 13 |
| §6.5 multilingua e fuzzy | 2, 6, 12, 13 |
| §6.6 esecuzione e prestazioni | 13, 14 |
| §7.1 pagine e SEO | 18, 19, 20 |
| §7.2 API e rate limit | 15 |
| §8 design | 16, 17, 18 |
| §9 deploy | 22 |
| §10 test | 14, 21 e ogni task |
| §12 conformità | Global Constraints, 10, 16 |
