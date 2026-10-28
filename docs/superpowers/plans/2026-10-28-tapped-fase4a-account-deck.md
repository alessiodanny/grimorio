# Tapped fase 4, tappa A — Piano di implementazione

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** entrare con Google o Discord, costruire deck partendo dalla ricerca, vederne statistiche, legalità e prezzo,
importarli ed esportarli in testo e condividerli con una pagina pubblica. Senza account il sito resta com'è.

**Architecture:** il client OAuth è `arctic`, dietro un'interfaccia `OAuthProvider` nostra (Google, Discord e un
provider finto per i test). Utenti, collegamenti ai provider e sessioni stanno in Postgres; il cookie porta un token di
cui il database tiene solo lo SHA-256, e un hook mette l'utente in `event.locals.user`. I deck sono due tabelle senza
chiavi esterne verso le carte. Statistiche, legalità e import/export sono TypeScript puro in `src/lib/deck/`, usato dal
server (con i dati dell'indice) e dall'editor nel browser (con i dati delle carte che il server gli manda). L'editor
salva ogni modifica con un'API JSON interna sotto `/api/me/`.

**Tech Stack:** quello delle fasi 1–3, più `arctic` (^3.7.0, solo lato server). Nessun'altra dipendenza.

**Spec:** `docs/superpowers/specs/2026-10-28-tapped-fase4-account-deck-collezione-design.md`, tappa A (§3). Chi esegue
legge sia questo piano sia la specifica. Dove la specifica fissa un valore, vale la specifica. La collezione (§7) è della
tappa B e qui non si tocca.

## Global Constraints

- `arctic` e i segreti OAuth si usano **solo** in `src/lib/server/auth/`. `*_CLIENT_SECRET`, token d'accesso e token di
  sessione non compaiono mai in log, errori salvati, risposte o pagine. Il token d'accesso del provider non si salva.
- Il database tiene **solo l'hash** del token di sessione. Niente IP, user agent o email in nessuna tabella nuova.
- **Ogni** lettura o modifica di un deck passa da una funzione che riceve l'id dell'utente e filtra per proprietario; un
  deck privato altrui è 404, mai 403.
- Con una sessione, ogni risposta HTML ha `Cache-Control: private, no-store`; senza sessione le pagine pubbliche non
  cambiano intestazioni né ricevono cookie.
- Nessuna chiave esterna verso `oracle_cards` o `printings` (l'import di Scryfall le svuota).
- `src/lib/deck/**` e `src/lib/query/**` restano TypeScript puro (niente SvelteKit, niente database): girano anche nel
  browser.
- I test non contattano mai Google o Discord: provider finto, `fetch` iniettato o URL controllati. Il provider finto è
  attivo solo con `TAPPED_FAKE_OAUTH=1`, che il deploy non imposta mai.
- Testi dell'interfaccia solo da Paraglide, in italiano e inglese. URL delle pagine con `localizeHref`, come le altre.

## Review Focus

1. **Sessioni e OAuth:** `state` e PKCE controllati, `next` solo interno, token mai in chiaro nel database, cookie con
   gli attributi della specifica §4.3, rinnovo e scadenza. Test nei Task 3, 4.
2. **Permessi:** nessun percorso (pagina, form action, API) legge o modifica un deck senza il controllo del
   proprietario. Test nei Task 10, 11, 17.
3. **Cache:** nessuna pagina con il nome dell'utente può finire in una cache condivisa. Test nel Task 3.
4. **Import/export:** un export riletto dall'import dà lo stesso deck; righe non valide segnalate, mai scartate in
   silenzio. Test nel Task 9.
5. **Legalità:** le regole di §6.5 con i casi limite (restricted, terre base, "any number", Partner, Background,
   identità). Test nel Task 8.
6. **Dati dell'utente:** export completo, cancellazione in cascata, deck pubblici spariti subito. Test nel Task 5.

---

## Mappa dei file

```
src/env.ts                                 GOOGLE_*, DISCORD_*, TAPPED_FAKE_OAUTH
src/app.d.ts                               App.Locals { user, session }
project.inlang/paraglide.config.ts         /auth/* fuori dalla localizzazione
src/hooks.server.ts                        + handleSession (dopo il rate limit, prima di Paraglide)
src/lib/server/db/tables.ts                users, accounts, sessions, decks, deck_cards (+ migrazione 0007)
src/lib/server/auth/
  config.ts          provider configurati dall'ambiente
  providers.ts       interfaccia OAuthProvider; Google, Discord (arctic); provider finto
  session.ts         token, hash, crea / valida / rinnova / invalida, pulizia
  handle.ts          handle che legge il cookie, locals, Cache-Control
  users.ts           trova o crea l'utente, collega e scollega provider, nome, export, cancellazione
  next.ts            `next` sicuro
src/lib/server/deck/
  limits.ts          limiti di §6.8
  ids.ts             id base62 e slug
  repo.ts            CRUD dei deck e delle carte, sempre con l'id del proprietario
  facts.ts           dall'indice ai DeckCardFacts del modulo puro
  names.ts           ricerca dei nomi per l'import (inglese, facce, `//`, nomi stampati, flavor)
src/lib/deck/                              puro, server e browser
  types.ts           Board, DeckEntry, DeckCardFacts
  stats.ts           conteggi, curva, colori, tipi, prezzo
  formats.ts         regole di costruzione per formato
  legality.ts        controllo di legalità
  text-import.ts     parser Arena / MTGO / lista
  text-export.ts     export nei tre formati
src/routes/login/+page.(server.ts|svelte)
src/routes/auth/[provider]/+server.ts, callback/+server.ts, src/routes/auth/fake/+page.(server.ts|svelte)
src/routes/logout/+server.ts
src/routes/account/+page.(server.ts|svelte)
src/routes/decks/+page.(server.ts|svelte), src/routes/decks/import/+page.(server.ts|svelte)
src/routes/deck/[id]/[[slug]]/+page.(server.ts|svelte), src/routes/deck/[id]/edit/+page.(server.ts|svelte)
src/routes/api/me/...                      API interna dell'editor (§6.7)
src/routes/sitemap/decks.xml/+server.ts
src/lib/ui/UserMenu.svelte, AddToDeck.svelte, DeckStats.svelte, DeckList.svelte, ManaCurve.svelte
src/lib/ui/deck-editor.svelte.ts           stato dell'editor e salvataggio ottimistico
tests/fixtures/fake-oauth.ts               riesporta il provider finto
```

---

## Milestone A — Accesso

### Task 1: Ambiente, dipendenza e provider

**Files:**
- Modify: `package.json` (`arctic`), `src/env.ts`, `project.inlang/paraglide.config.ts`
- Create: `src/lib/server/auth/config.ts`, `src/lib/server/auth/providers.ts`, `tests/fixtures/fake-oauth.ts`
- Test: `tests/unit/auth/config.test.ts`, `tests/unit/auth/providers.test.ts`

**Interfaces:**

```ts
export type ProviderId = 'google' | 'discord' | 'fake';
export interface ProviderIdentity { id: string; name: string }
export interface OAuthProvider {
	id: ProviderId;
	authorizationUrl(state: string, codeVerifier: string): URL;
	/** Scambia il codice e legge id e nome; lancia OAuthError su qualsiasi risposta inattesa. */
	identify(code: string, codeVerifier: string): Promise<ProviderIdentity>;
}
export function authProviders(env: Record<string, string | undefined>, origin: string): Map<ProviderId, OAuthProvider>;
```

- Variabili: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`,
  `TAPPED_FAKE_OAUTH`. Un provider c'è solo con entrambe le sue variabili; `fake` solo con `TAPPED_FAKE_OAUTH=1`.
  URL di ritorno: `<origin>/auth/<id>/callback`, con `origin` da `ORIGIN` (in sviluppo, l'origine della richiesta).
- Google: scope `openid profile`; id e nome dal token ID (`decodeIdToken` di arctic: `sub`, `name`). Discord: scope
  `identify`; id e nome da `GET https://discord.com/api/users/@me` (`global_name ?? username`). `fetch` iniettabile per i
  test. Nomi vuoti → `"Utente"`/`"User"` scelto dalla route, non qui: il provider restituisce la stringa com'è, tagliata
  a 40 caratteri.
- Il provider finto: `authorizationUrl` punta a `/auth/fake?state=...`; `identify` decodifica il codice `id:nome`.
- `/auth/*` escluso dalla strategia di Paraglide (come `/api/*`): gli URL di ritorno non hanno prefisso di lingua.

- [x] **Step 1:** test unitari che falliscono: provider configurati (nessuno, solo Google, entrambi, variabile vuota),
  `fake` solo con `"1"`, URL di autorizzazione con `state`, `code_challenge_method=S256` e scope giusti; Discord
  `identify` con `fetch` finto (`global_name`, fallback `username`, 401 → `OAuthError`); Google con un token ID firmato
  a caso (arctic non verifica la firma: lo scambio è diretto con Google su TLS).
- [x] **Step 2:** implementa; `pnpm add arctic`. `pnpm test -- auth`. Atteso: PASS.
- [x] **Step 3:** commit `feat(auth): provider OAuth Google, Discord e finto`.

> **Fatto.** `arctic` usa il `fetch` globale per lo scambio del codice: i test lo sostituiscono con
> `vi.stubGlobal`; `/users/@me` di Discord usa il `fetch` iniettato. La pagina del provider finto sarà un
> `+server.ts` che risponde HTML semplice (Task 4): `/auth/*` è fuori da Paraglide, e una pagina col layout lì non
> avrebbe la lingua.


### Task 2: Tabelle di utenti, sessioni e deck

**Files:**
- Modify: `src/lib/server/db/tables.ts`; migrazione generata con `pnpm db:generate --name=accounts_decks`
- Test: `tests/int/accounts-schema.test.ts`

- Colonne, chiavi e indici esattamente come la specifica §5.1. Vincoli `CHECK` su `visibility`, `board`,
  `quantity` (1–250) e lunghezze di nome e descrizione; `ON DELETE CASCADE` da `users` verso tutto il resto.
- Tipi esportati: `Board`, `DeckVisibility`.

- [x] **Step 1:** test d'integrazione che falliscono: colonne, PK, unicità `(user_id, provider)`, cascata da `users`,
  `CHECK` rifiutati, nessun vincolo verso `oracle_cards`/`printings` (un deck sopravvive a `DELETE FROM printings`).
- [x] **Step 2:** schema e migrazione. `pnpm test:int accounts-schema`. Atteso: PASS.
- [x] **Step 3:** commit `feat(db): utenti, sessioni e deck`.

> **Fatto.** Migrazione `0007_accounts_decks.sql` generata da drizzle-kit, con i `CHECK` dichiarati nello
> schema (`check()` di drizzle). `Board` e `DeckVisibility` stanno in `tables.ts`.


### Task 3: Sessioni e hook

**Files:**
- Create: `src/lib/server/auth/session.ts`, `src/lib/server/auth/handle.ts`
- Modify: `src/app.d.ts`, `src/hooks.server.ts`
- Test: `tests/int/session.test.ts`, `tests/unit/auth/handle.test.ts`

**Interfaces:**

```ts
export const SESSION_COOKIE = 'tapped_session';
export interface SessionUser { id: string; displayName: string }
export function createSession(db: Db, userId: string, now?: Date): Promise<{ token: string; expiresAt: Date }>;
export function validateSession(db: Db, token: string, now?: Date): Promise<{ user: SessionUser; sessionId: string; expiresAt: Date; renewed: boolean } | null>;
export function invalidateSession(db: Db, sessionId: string): Promise<void>;
export function invalidateUserSessions(db: Db, userId: string): Promise<void>;
export function purgeSessions(sql: Sql, now?: Date): Promise<number>;
export function createSessionHandle(deps: { db: Db; secure: boolean }): Handle;
```

- Specifica §4.3: 32 byte da `crypto.getRandomValues`, base64url; id = SHA-256 esadecimale; 30 giorni, rinnovo sotto i
  15 (aggiorna `expires_at` e riscrive il cookie); scaduta → cancellata e `null`.
- L'handle: senza cookie non tocca il database. Cookie non valido → lo cancella. Con un utente, dopo `resolve`, se la
  risposta è HTML imposta `Cache-Control: private, no-store` (sovrascrive quello della pagina).
- In `hooks.server.ts`: `sequence(handleRateLimit, handleSession, handleParaglide)`.

- [x] **Step 1:** test che falliscono: il database ha l'hash e non il token; validazione, rinnovo a 16 e a 14 giorni,
  scadenza, invalidazione singola e di tutte, pulizia; l'handle senza cookie non chiama il database, cookie con
  `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` solo se richiesto, `Cache-Control` privato solo con utente e solo
  su HTML.
- [x] **Step 2:** implementa. `pnpm test -- auth && pnpm test:int session`. Atteso: PASS.
- [x] **Step 3:** commit `feat(auth): sessioni nel database e hook`.

> **Fatto.** `createSessionHandle(db: () => Db, now?)` invece di `{ db, secure }`: `Secure` dipende dal protocollo
> dell'URL (https in produzione con `ORIGIN`, http in sviluppo e negli e2e). `locals` ha `user` e `sessionId`. I test
> dell'handle stanno in `tests/int/session.test.ts` (serve il database), non in un file unitario.


### Task 4: Login, callback e logout

**Files:**
- Create: `src/lib/server/auth/users.ts` (parte: `signIn`), `src/lib/server/auth/next.ts`, `src/routes/login/*`,
  `src/routes/auth/[provider]/+server.ts`, `src/routes/auth/[provider]/callback/+server.ts`,
  `src/routes/auth/fake/*`, `src/routes/logout/+server.ts`
- Test: `tests/unit/auth/next.test.ts`, `tests/int/auth-routes.test.ts`

**Interfaces:**

```ts
export function safeNext(raw: string | null): string | null; // solo '/…', mai '//', '/\', schema o controlli
export function signIn(db: Db, provider: ProviderId, identity: ProviderIdentity, current: SessionUser | null):
	Promise<{ kind: 'signed-in' | 'created' | 'linked'; userId: string } | { kind: 'taken' }>;
```

- Flusso di §4.2. Cookie `tapped_oauth` (`HttpOnly`, 10 minuti, `Path=/auth`) con `state`, verificatore e `next`;
  cancellato nella callback qualunque sia l'esito.
- Errori (provider sconosciuto o non configurato → 404; `error` dal provider, `state` diverso o cookie mancante,
  `OAuthError`) → redirect a `/<lingua>/login?error=<codice>`; la pagina mostra il messaggio tradotto. La lingua viene
  da `next` o, senza, dalla lingua base.
- `taken` (provider già di un altro utente, specifica §4.4) → redirect a `/account?error=taken`.
- `/logout` solo `POST` (form nell'intestazione): cancella sessione e cookie, redirect alla home.
- `/login`: un pulsante per provider configurato; senza provider, 404. Con una sessione già aperta, redirect a `next`.
- `/auth/fake`: pagina con un campo nome e un pulsante, esiste solo col provider finto.

- [x] **Step 1:** test che falliscono: `safeNext` (casi validi e `//evil`, `/\evil`, `https:`, `%2F%2F`, controlli);
  con il provider finto: nuovo utente creato con il nome del provider e sessione; secondo accesso stesso utente;
  `state` sbagliato → login con errore e nessuna sessione; collegamento con sessione aperta; `taken`; logout via `GET`
  rifiutato; provider non configurato 404; il cookie OAuth sparisce dopo la callback.
- [x] **Step 2:** implementa. `pnpm test -- auth && pnpm test:int auth-routes`. Atteso: PASS.
- [x] **Step 3:** commit `feat(auth): accesso, callback e uscita`.

---

> **Fatto.** Il flusso sta in `src/lib/server/auth/flow.ts` (`startOAuth`, `completeOAuth`), le route sono sottili.
> `signIn` ha un esito in più, `provider-linked` (l'utente ha già un altro account di quel provider), e riceve il
> nome di riserva ("Giocatore"/"Player") nella lingua di `next`. La pagina del provider finto è
> `/auth/fake-provider` (`+server.ts` con HTML semplice): su `/auth/fake` coprirebbe la rotta d'avvio
> `/auth/[provider]`, come si è visto provando nel browser. SvelteKit 3 vuole `{ external: true }` per il redirect al
> provider. Il dev server legge `TAPPED_FAKE_OAUTH` solo all'avvio: in `.claude/launch.json` (non committato) c'è la
> configurazione `dev-fake-oauth`.


## Milestone B — Account

### Task 5: Pagina account, export e cancellazione

**Files:**
- Modify: `src/lib/server/auth/users.ts`
- Create: `src/routes/account/+page.server.ts`, `src/routes/account/+page.svelte`,
  `src/routes/account/export/+server.ts`
- Test: `tests/int/account.test.ts`

**Interfaces:**

```ts
export function renameUser(db: Db, userId: string, name: string): Promise<void>; // 2–40 caratteri dopo trim
export function unlinkProvider(db: Db, userId: string, provider: ProviderId): Promise<'ok' | 'last'>;
export function exportUser(db: Db, userId: string): Promise<UserExport>;      // JSON di §8
export function deleteUser(db: Db, userId: string): Promise<void>;           // cascata
```

- Form action: `rename`, `unlink`, `logoutAll`, `delete` (con checkbox di conferma obbligatoria). Collega: link a
  `/auth/<provider>?next=/account` per i provider non ancora collegati.
- `GET /account/export` → `tapped-<data>.json` con `Content-Disposition: attachment` e `no-store`; la struttura ha
  `version: 1` e campi pensati per accogliere la collezione nella tappa B.
- Dopo `delete`: cookie cancellato e redirect alla home con un messaggio (`?deleted=1`, toast).

- [x] **Step 1:** test che falliscono: rinomina (limiti), scollegamento dell'ultimo provider rifiutato, export con
  account, provider e deck con le carte, nessun hash di sessione nell'export, cancellazione che toglie tutto (righe in
  ogni tabella a zero per quell'utente) e lascia gli altri utenti intatti, pagina senza sessione → redirect a login.
- [x] **Step 2:** implementa. `pnpm test:int account`. Atteso: PASS.
- [x] **Step 3:** commit `feat(account): nome, provider, export e cancellazione`.

> **Fatto.** `requireUser` (`src/lib/server/auth/guard.ts`) rimanda a `/login?next=...` da pagine, azioni ed export.
> `unlinkProvider` restituisce anche `not-linked`; l'export ha `version: 1` (la collezione si aggiunge nella tappa B).
> Nuovo token di colore `danger` (il rosso del mana) per la cancellazione.


### Task 6: Intestazione e privacy

**Files:**
- Create: `src/lib/ui/UserMenu.svelte`
- Modify: `src/routes/+layout.server.ts`, `src/routes/+layout.svelte`, `src/routes/privacy/+page.svelte` (e il suo
  `+page.server.ts` se serve), `messages/it.json`, `messages/en.json`
- Test: `tests/unit/ui/user-menu.test.ts` (se c'è logica da estrarre), e2e nel Task 17

- Il layout passa `{ user: { name } | null, authEnabled }`. Intestazione: "Accedi" (con `next` = pagina corrente) o un
  menu con l'iniziale del nome: I miei deck, Account, Esci (form `POST /logout`). Su mobile entra nello spazio attuale
  senza andare a capo (fase 1: intestazione mobile).
- Privacy: sezione **Account** di §9, mostrata solo con `authEnabled`; link alle informative di Google e Discord.

- [x] **Step 1:** implementa e prova a mano (dev server, provider finto): con e senza sessione, mobile e desktop, tema
  chiaro e scuro.
- [x] **Step 2:** `pnpm check && pnpm lint`. Atteso: puliti.
- [x] **Step 3:** commit `feat(ui): accesso nell'intestazione e privacy degli account`.

---

> **Fatto.** Il menu utente è un `<details>` (funziona senza JavaScript; Esc e clic fuori lo chiudono). Dopo la
> cancellazione la home mostra un toast e toglie `?deleted=1` dall'URL. Sotto i 400px la scritta "Tapped" diventa
> `sr-only` (resta il simbolo): con "Accedi" l'intestazione sforava di 35px a 360px. La privacy cambia anche
> introduzione e descrizione quando l'accesso è attivo ("nessun account, nessun cookie" non sarebbe più vero); una
> sezione può citare più informative. Provato nel browser con il provider finto: accesso, menu, rinomina, export,
> privacy, cancellazione, intestazione a 360px.


## Milestone C — Il modulo dei deck (puro)

### Task 7: Dati delle carte per i deck e statistiche

**Files:**
- Modify: `src/lib/server/index/build.ts` e `src/lib/query/types.ts` (`producedMana`)
- Create: `src/lib/deck/types.ts`, `src/lib/deck/stats.ts`, `src/lib/server/deck/facts.ts`
- Test: `tests/unit/deck/stats.test.ts`, `tests/unit/deck/facts.test.ts`, aggiornare i test dell'indice

**Interfaces:**

```ts
export type Board = 'commander' | 'main' | 'side' | 'maybe';
export interface DeckCardFacts {
	oracleId: string; name: string; manaCost: string; manaSymbols: Record<string, number>; cmc: number;
	types: string[];            // tipi principali della faccia anteriore: 'creature', 'land', …
	supertypes: string[];       // 'legendary', 'basic', …
	subtypes: string[];         // per 'background'
	identity: string;           // lettere WUBRG
	producedMana: string[];
	legalities: Record<string, string>;
	anyNumber: boolean;         // "A deck can have any number of cards named …"
	canBeCommander: boolean;    // creatura leggendaria o "can be your commander"
	pairing: Array<'partner' | 'partner-with' | 'friends-forever' | 'choose-background' | 'doctors-companion'>;
	image: string | null; printing: { id: string; set: string; cn: string; lang: string } | null;
	priceCm: number | null; priceCt: number | null;
}
export interface DeckEntry { board: Board; quantity: number; card: DeckCardFacts | null; cardName: string }
export function deckStats(entries: DeckEntry[]): DeckStats;
export function cardFacts(index: SearchIndex, oracleId: string, printingId: string | null): DeckCardFacts | null;
```

- `producedMana` dall'array `produced_mana` di Scryfall (`oracle_cards.data`), letto in `loadIndex` senza caricare il
  resto di `data`.
- Prezzo con `printingId`: quello della stampa; senza, il minimo tra le stampe non digitali (separatamente per `cm` e
  `ct`). Statistiche come §6.5: curva su main + comandante senza terre (0–6, 7+, permanenti / non permanenti), simboli
  per colore (ibridi a entrambi, phyrexiani al loro colore), terre per colore prodotto, tipi, prezzo totale con
  conteggio delle carte senza prezzo; maybeboard escluso; carte sconosciute (`card: null`) contate a parte.

- [x] **Step 1:** test che falliscono: `cardFacts` su carte della fixture `mini` (creatura, terra base, carta a due
  facce, leggendaria, Partner), prezzo con e senza stampa; statistiche su un deck d'esempio scritto a mano.
- [x] **Step 2:** implementa. `pnpm test -- deck index`. Atteso: PASS.
- [x] **Step 3:** commit `feat(deck): dati delle carte e statistiche`.

> **Fatto.** Differenze dall'interfaccia: `copyLimit: number | null` al posto di `anyNumber` (copre anche "up to
> seven/nine cards named": Seven Dwarves, Nazgûl) e `partnerWith` col nome del partner, per il controllo reciproco;
> `factsOf(card, printingId)` esportata accanto a `cardFacts`. Il prezzo Cardmarket è quello che mostra la ricerca
> (il minimo della price guide, `cm` dell'indice), non il trend citato in §6.5: così deck e risultati danno lo stesso
> numero. `producedMana` è letto da `data->'produced_mana'` in `loadIndex`; le fixture lo prendono dalla riga
> intera. `Board` vive in `src/lib/deck/types.ts` e `tables.ts` lo riesporta.


### Task 8: Formati e legalità

**Files:**
- Create: `src/lib/deck/formats.ts`, `src/lib/deck/legality.ts`
- Test: `tests/unit/deck/legality.test.ts`

**Interfaces:**

```ts
export interface FormatRules { minMain: number; exactMain?: number; maxCopies: 1 | 4; maxSide: number; commander: boolean }
export const FORMAT_RULES: Readonly<Record<string, FormatRules>>; // solo i formati di cui conosciamo le regole
export type LegalityProblem =
	| { code: 'card-not-legal' | 'card-banned'; name: string }
	| { code: 'restricted-copies' | 'too-many-copies'; name: string; count: number; max: number }
	| { code: 'main-size'; count: number; min?: number; exact?: number }
	| { code: 'side-size'; count: number; max: number }
	| { code: 'commander-count' | 'commander-not-eligible' | 'commander-pairing'; names: string[] }
	| { code: 'outside-identity'; name: string }
	| { code: 'unknown-card'; name: string };
export function checkLegality(format: string, entries: DeckEntry[]): { legal: boolean; rulesKnown: boolean; problems: LegalityProblem[] };
```

- Regole di §6.5. Formati costruiti da 60 (min 60, 4 copie, sideboard 15): standard, pioneer, modern, legacy,
  vintage, pauper, premodern, oldschool, historic, timeless, alchemy, future (chiavi verificate sui dati del
  2026-10-28: `explorer` non c'è più). Con comandante (singleton, niente
  sideboard): commander (100 esatte), brawl (100), standardbrawl (60), paupercommander (100; il controllo di rarità del
  comandante è fuori). Tutti gli altri, oathbreaker compreso, hanno regole proprie: `rulesKnown: false`, solo carte.
- Comandanti: in `commander` riquadro; 2 solo se la coppia è valida (Partner con Partner, "Partner with" reciproco per
  nome, "Friends forever" con "Friends forever", "Choose a Background" con un Background, "Doctor's companion" con un
  Dottore). Le carte "can be your commander" contano come eleggibili.
- I messaggi tradotti si costruiscono nell'interfaccia dai codici (niente testo in questo modulo).

- [x] **Step 1:** test che falliscono per ogni codice di problema e i casi limite: restricted in vintage con 1 e 2
  copie, terre base oltre 4, "any number", sideboard 16, Commander 99+1, comandante non leggendario, due comandanti
  senza Partner, Background, carta fuori identità, carta sconosciuta, formato senza regole, nessun formato.
- [x] **Step 2:** implementa. `pnpm test -- deck`. Atteso: PASS.
- [x] **Step 3:** commit `feat(deck): regole dei formati e legalità`.

> **Fatto.** `FormatRules` ha `commander: 'legendary' | 'legendary-or-planeswalker' | 'creature' | null`: in Brawl
> guida anche un planeswalker leggendario, in Pauper Commander qualsiasi creatura. `FORMATS` elenca i formati per
> l'editor (prima quelli con regole). `validPair` è esportata. Una carta `restricted` oltre la copia dà
> `restricted-copies` anche nei formati senza regole note.


### Task 9: Import ed export in testo

**Files:**
- Create: `src/lib/deck/text-import.ts`, `src/lib/deck/text-export.ts`, `src/lib/server/deck/names.ts`
- Test: `tests/unit/deck/text-import.test.ts`, `tests/unit/deck/text-export.test.ts`, `tests/unit/deck/names.test.ts`

**Interfaces:**

```ts
export interface ParsedLine { line: number; raw: string; board: Board; quantity: number; name: string; set?: string; cn?: string }
export function parseDeckText(text: string): { lines: ParsedLine[]; errors: Array<{ line: number; raw: string; code: 'syntax' | 'quantity' }> };
export type ExportFormat = 'arena' | 'mtgo' | 'plain';
export function exportDeck(format: ExportFormat, entries: DeckEntry[]): string;
export function resolveNames(index: SearchIndex, lines: ParsedLine[]): {
	resolved: Array<ParsedLine & { oracleId: string; printingId: string | null }>;
	unresolved: ParsedLine[]; warnings: Array<{ line: number; code: 'printing-not-found' | 'ambiguous' }>;
};
```

- Formati e regole di §6.3 (quantità `4`, `4x`, `x4` no; `SB:`; intestazioni con o senza `:`, anche in minuscolo;
  riga vuota MTGO; compagno in sideboard; righe di commento `//` e `#` ignorate). Quantità oltre 250 → errore di riga.
- `names.ts`: una mappa costruita una volta per indice (`WeakMap<SearchIndex, …>`) da nome normalizzato (con
  `normalize` della fase 1) a carta: nome inglese, nome completo con `//`, ogni faccia, nomi localizzati, flavor name.
  Tra più carte con lo stesso nome vince quella non extra (§13 della specifica); `ambiguous` negli avvisi.
- Export come la tabella di §6.3; Arena usa set e numero solo con la stampa.

- [x] **Step 1:** test che falliscono: un esempio reale per formato (Arena da MTG Arena, MTGO, lista con intestazioni
  Moxfield), `SB:`, righe non valide con numero di riga, nomi (`Delver of Secrets`, `Fire // Ice`, `Fulmine`,
  maiuscole e accenti, flavor name), set e numero esistenti e non, andata e ritorno in ciascun formato.
- [x] **Step 2:** implementa. `pnpm test -- deck`. Atteso: PASS.
- [x] **Step 3:** commit `feat(deck): import ed export in testo`.

---

> **Fatto.** `DeckCardFacts` ha `exportName` (faccia anteriore delle carte a due facce e delle avventure, nome
> intero delle split e aftermath, come scrivono Arena e MTGO) e `DeckEntry` un `printingId` facoltativo: l'export
> Arena mette set e numero solo per la stampa scelta. L'import salta il blocco `About` di Arena, accetta righe senza
> quantità (1 copia) e intestazioni come `MAINBOARD (8):`; `resolveNames` restituisce anche `cardName`. In MTGO il
> comandante torna nel main: il formato non ha intestazioni.


## Milestone D — Deck sul server

### Task 10: Repository dei deck e API interna

**Files:**
- Create: `src/lib/server/deck/limits.ts`, `src/lib/server/deck/ids.ts`, `src/lib/server/deck/repo.ts`,
  `src/lib/server/api/me.ts` (handler puri), `src/routes/api/me/decks/+server.ts`,
  `src/routes/api/me/decks/[id]/+server.ts`, `src/routes/api/me/decks/[id]/cards/+server.ts`,
  `src/routes/api/me/decks/[id]/cards/move/+server.ts`, `src/routes/api/me/decks/[id]/import/+server.ts`,
  `src/routes/api/me/decks/import/preview/+server.ts`, `src/routes/api/me/decks/recent/+server.ts`
- Test: `tests/unit/deck/ids.test.ts`, `tests/int/deck-repo.test.ts`, `tests/int/api-me.test.ts`

**Interfaces:**

```ts
export function newDeckId(): string;                // 10 caratteri [0-9A-Za-z], crypto
export function deckSlug(name: string): string;      // ascii, minuscolo, trattini, ≤ 60, mai 'edit' (→ 'deck')
export function createDeck(db: Db, userId: string, input: DeckInput): Promise<Deck>;
export function getDeckForViewer(db: Db, id: string, viewerId: string | null): Promise<{ deck: Deck; cards: DeckCardRow[]; owner: { displayName: string }; isOwner: boolean } | null>;
export function updateDeck(db: Db, userId: string, id: string, patch: Partial<DeckInput>): Promise<Deck | null>;
export function deleteDeck(db: Db, userId: string, id: string): Promise<boolean>;
export function setCard(db: Db, userId: string, id: string, change: { board: Board; oracleId: string; printingId?: string | null; quantity: number; cardName: string }): Promise<'ok' | 'not-found' | 'limit'>;
export function moveCard(db: Db, userId: string, id: string, move: { oracleId: string; from: Board; to: Board }): Promise<'ok' | 'not-found'>;
export function replaceCards(db: Db, userId: string, id: string, cards: NewDeckCard[]): Promise<'ok' | 'not-found' | 'limit'>;
export function copyDeck(db: Db, userId: string, sourceId: string): Promise<Deck | null>; // solo se pubblico o proprio
export function listDecks(db: Db, userId: string): Promise<DeckSummary[]>;
```

- Ogni funzione che modifica filtra per `user_id` nella stessa query; ogni modifica aggiorna `decks.updated_at` nella
  stessa transazione. `moveCard` somma le quantità se la carta è già nel riquadro di arrivo.
- Limiti di §6.8 da `limits.ts`; import limitato a 30 all'ora per utente con `createRateLimiter` (chiave: id utente).
- API di §6.7: `{ error: { code, message } }` come la fase 1 (`unauthorized` 401, `not_found` 404, `limit` 422,
  `invalid` 400, `rate_limited` 429); corpo JSON validato a mano come `nlApi`; `Cache-Control: no-store`. Le risposte
  che cambiano le carte restituiscono i `DeckCardFacts` della riga (l'editor non ha l'indice).

- [x] **Step 1:** test che falliscono: id e slug; CRUD; un altro utente non legge un deck privato né modifica nulla
  (anche conoscendo l'id); quantità 0 toglie; spostamento con somma; limiti (201° deck, 501ª riga, 251 copie); copia di
  un deck pubblico altrui sì, privato no; API senza sessione 401; `Content-Type` diverso da JSON 415; import oltre 30
  all'ora 429.
- [x] **Step 2:** implementa. `pnpm test -- deck && pnpm test:int deck-repo api-me`. Atteso: PASS.
- [x] **Step 3:** commit `feat(deck): repository e API interna`.

> **Fatto.** `setCard` ha `{ add: true }` per aggiungere copie ("Aggiungi a un deck") e restituisce le copie
> risultanti; aggiungendo senza stampa resta quella scelta. `createDeck` accetta già le carte (import e copia) e
> blocca la riga dell'utente, così due creazioni parallele non superano il limite. Le carte dell'import passano da
> `previewImport` (`src/lib/server/deck/import.ts`), che anche le pagine useranno; il limite di 30 import l'ora è lì.
> Le route sono sottili: tutto in `src/lib/server/api/me.ts` (`meRoute` per sessione, JSON e `no-store`). Con le
> nuove route i tipi di `resolve()` di SvelteKit superano le 25 combinazioni che TypeScript confronta: `resolve(
> localizeHref(x) as Path)` è diventato `resolve(localized(x))` (`src/lib/ui/localized.ts`) in 13 file.


### Task 11: Pagine dei deck

**Files:**
- Create: `src/routes/decks/*`, `src/routes/decks/import/*`, `src/routes/deck/[id]/[[slug]]/*`,
  `src/lib/ui/DeckList.svelte`, `src/lib/ui/DeckStats.svelte`, `src/lib/ui/ManaCurve.svelte`,
  `src/lib/ui/legality-message.ts`
- Modify: `messages/it.json`, `messages/en.json`
- Test: `tests/int/deck-pages.test.ts`, `tests/unit/ui/legality-message.test.ts`

- `/decks` (§6.1): lista con nome, formato, carte, badge di legalità, prezzo, ultima modifica; "Nuovo deck" (form
  action che crea e apre l'editor), "Importa".
- `/decks/import`: nome, formato, area di testo; "Anteprima" (form action, nessun salvataggio) mostra riconosciute,
  non riconosciute e avvisi; "Crea il deck" salva le riconosciute. Funziona senza JavaScript.
- `/deck/<id>/<slug>` (§6.4): slug mancante o diverso → 301 allo slug giusto; privato altrui → 404; con indice in
  caricamento, stato `loading` e `no-store` come le altre pagine. Testata, liste per riquadro e tipo, `DeckStats`
  (curva, colori, tipi, prezzo), problemi di legalità con messaggi tradotti, descrizione in testo semplice, pulsanti
  (Modifica, Esporta nei tre formati come download `.txt`, Copia nei miei deck, Condividi). Vista a immagini come la
  ricerca.
- SEO: `SeoHead` con titolo, descrizione (formato, numero di carte, comandante), canonico, `og:image` (copertina di
  §6.6); privato → `noindex`.

- [x] **Step 1:** test che falliscono: load di `/decks` senza sessione → redirect; pagina pubblica senza sessione con
  dati e senza `private`; privata altrui 404; slug sbagliato 301; export `.txt`; azione di import con anteprima e
  creazione; messaggi di legalità per ogni codice in entrambe le lingue.
- [x] **Step 2:** implementa; prova a mano mobile e desktop. `pnpm test:int deck-pages && pnpm check`. Atteso: PASS.
- [x] **Step 3:** commit `feat(deck): pagine dei deck, import e vista pubblica`.

> **Fatto.** Pagine `/decks`, `/decks/import` (anteprima e creazione come form action, senza JavaScript),
> `/deck/<id>/<slug>` e l'export `/deck/<id>/export?format=` (anche `export` è uno slug riservato). Statistiche e
> legalità si calcolano nel componente con `src/lib/deck/`, come farà l'editor; il raggruppamento per tipo sta in
> `src/lib/deck/groups.ts`, i nomi dei formati in `format-names.ts`. "Nuovo deck" e "Copia" aprono per ora la vista:
> l'editor arriva col Task 13 (anche "Modifica" punta lì). Provando un import vero è uscito un caso reale: "Swords to
> Plowshares" è anche il retro di "Emeritus of Truce", quindi il nome intero di una carta ora vince sul nome di una
> faccia (`names.ts`). In Commander un deck con sideboard dice "questo formato non ha sideboard".


### Task 12: Sitemap dei deck pubblici

**Files:**
- Create: `src/routes/sitemap/decks.xml/+server.ts`
- Modify: `src/lib/server/pages/sitemap.ts`, `src/routes/sitemap.xml/+server.ts`
- Test: `tests/int/sitemap.test.ts` (estendere)

- `decks.xml` con i deck pubblici (entrambe le lingue, `lastmod` = `updated_at`), ordinati per `updated_at`
  decrescente, al massimo `SITEMAP_CHUNK_SIZE` (oltre: blocchi `decks-N.xml`, solo se serve: per ora un blocco e un
  avviso nel log oltre il limite). L'indice della sitemap lo elenca solo se c'è almeno un deck pubblico.

- [x] **Step 1:** test che falliscono: deck pubblico presente, privato assente, deck di un utente cancellato assente,
  indice con e senza deck.
- [x] **Step 2:** implementa. `pnpm test:int sitemap`. Atteso: PASS.
- [x] **Step 3:** commit `feat(seo): sitemap dei deck pubblici`.

---

> **Fatto.** `decks.xml` (fino a `SITEMAP_CHUNK_SIZE` deck, con `lastmod`; oltre, un avviso nel log) e
> l'indice che lo elenca solo se c'è almeno un deck pubblico. Committato insieme al Task 11: i test delle pagine e
> della sitemap stanno nello stesso file.


## Milestone E — Editor

### Task 13: Editor del deck

**Files:**
- Create: `src/routes/deck/[id]/edit/*`, `src/lib/ui/deck-editor.svelte.ts`, `src/lib/ui/DeckEditorRow.svelte`,
  `src/lib/ui/PrintingPicker.svelte`
- Modify: `messages/it.json`, `messages/en.json`; se serve, `src/lib/ui/SearchBar.svelte` (riuso senza navigazione)
- Test: `tests/unit/ui/deck-editor.test.ts`, e2e nel Task 17

- Specifica §6.2. Il load (solo proprietario, altrimenti 404) passa deck, righe con `DeckCardFacts` e l'elenco dei
  formati. Lo stato (`DeckEditor`, classe con rune) applica ogni modifica subito, chiama l'API e, se fallisce, torna
  indietro e mostra un toast; le chiamate sulla stessa riga sono in coda, così l'ordine resta quello dei clic.
- Barra di ricerca a destra (sotto, su mobile) che usa `GET /api/search` e mostra risultati compatti con "+" e il menu
  dei riquadri; in modalità naturale usa `POST /api/nl` e poi la ricerca con la query ottenuta. Per Commander, il
  suggerimento `id<=` con un clic.
- Statistiche e legalità ricalcolate nel browser con `src/lib/deck/` a ogni modifica.
- `PrintingPicker`: stampe della carta da `GET /api/cards/<oracleId>` (fase 1), con set, numero, lingua e prezzi.
- Campi del deck (nome, formato, visibilità, descrizione) salvati con `PATCH` alla perdita del focus; "Elimina deck"
  con conferma.

- [x] **Step 1:** test unitari dello stato che falliscono: aggiunta, quantità, spostamento, rollback su errore, coda
  per riga, statistiche aggiornate (con `fetch` finto).
- [x] **Step 2:** implementa; prova a mano con il provider finto: deck Commander e deck da 60, mobile e desktop.
  `pnpm test -- ui && pnpm check && pnpm lint`. Atteso: puliti.
- [x] **Step 3:** commit `feat(deck): editor`.

> **Fatto.** Lo stato (`DeckEditor`) applica subito ogni modifica e la salva; in caso di errore tornano indietro
> solo le righe di quella carta (copie esplicite, non `$state.snapshot`, che fuori dal browser restituisce gli stessi
> oggetti). Le carte appena aggiunte restano "in attesa" (escluse dalle statistiche) finché il server non manda i
> loro dati. `NlSearch` accetta un `onquery`: nell'editor la frase tradotta diventa la query della ricerca. Dal
> browser: la ricerca è sopra la lista su telefono (sotto, come da specifica, costringeva a scorrere tutto il deck);
> nell'editor la lista è a una colonna e, sotto `sm`, costo e prezzo lasciano spazio al nome. "Sostituisci da testo"
> sta in fondo all'editor. "Nuovo deck" apre l'editor.


### Task 14: "Aggiungi a un deck" da ricerca e scheda carta

**Files:**
- Create: `src/lib/ui/AddToDeck.svelte`
- Modify: i componenti dei risultati (`ResultsGrid.svelte`, `ResultsText.svelte`, `ResultsSplit.svelte`),
  `src/routes/card/[set]/[number]/[[lang]]/+page.svelte`, messaggi
- Test: e2e nel Task 17

- Solo con una sessione (dal layout). Un pulsante apre un menu con i deck recenti (`GET /api/me/decks/recent`,
  caricato al primo clic) e "Nuovo deck"; la scelta aggiunge 1 copia al main (`PUT .../cards`, quantità +1) e mostra un
  toast con il link al deck. Dalla scheda carta passa la stampa che si sta guardando.
- Accessibile da tastiera (menu con frecce ed Esc, come gli altri menu del sito); non sposta il layout dei risultati.

- [x] **Step 1:** implementa; prova a mano in tutte e tre le viste dei risultati e nella scheda carta.
- [x] **Step 2:** `pnpm check && pnpm lint && pnpm test`. Atteso: puliti.
- [x] **Step 3:** commit `feat(deck): aggiungi a un deck dalla ricerca e dalla scheda carta`.

---

> **Fatto.** `AddToDeck` è un `<details>` (Esc e clic fuori lo chiudono) che carica i deck recenti al primo
> clic; "Nuovo deck" crea il deck e ci aggiunge la carta. Sta sull'immagine nella griglia, in fondo alla riga nella
> vista a testo e, nella vista divisa, sopra l'anteprima (le righe lì sono opzioni di un listbox, niente pulsanti
> dentro); nella scheda carta passa la stampa che si sta guardando. Sui telefoni il menu è un pannello in fondo allo
> schermo; la lista della vista a testo non ha più `overflow-hidden` (tagliava il menu), gli angoli li arrotondano la
> prima e l'ultima riga. Provato nel browser: griglia, testo, scheda carta con stampa, nuovo deck.


## Milestone F — Chiusura

### Task 15: Pulizia notturna delle sessioni

**Files:**
- Modify: `src/lib/server/prices/run-prices.ts` (accanto a `purgeNl`)
- Test: `tests/int/run-prices.test.ts` (estendere)

- `purgeSessions` nel job notturno; un errore si registra e non ferma il job, come `purgeNl`.

- [x] **Step 1:** test che fallisce: dopo il job, sessioni scadute cancellate e valide intatte.
- [x] **Step 2:** implementa. `pnpm test:int run-prices`. Atteso: PASS.
- [x] **Step 3:** commit `feat(auth): pulizia notturna delle sessioni scadute`.

> **Fatto.** `purgeSessions` subito dopo `purgeNl` nel job dei prezzi; un errore si registra e non ferma il job.


### Task 16: Sicurezza: controllo incrociato dei permessi

**Files:**
- Test: `tests/int/permissions.test.ts`

- Un test che elenca **ogni** route nuova (pagine, form action, API) e la chiama come: nessuno, proprietario, altro
  utente; risultati attesi in una tabella. Una route nuova senza riga nella tabella fa fallire il test (si confronta con
  i file sotto `src/routes/{account,decks,deck,api/me}`).

- [x] **Step 1:** scrivi il test; correggi quello che fallisce.
- [x] **Step 2:** `pnpm test:int permissions`. Atteso: PASS.
- [x] **Step 3:** commit `test(deck): permessi di ogni route`.

> **Fatto.** 24 righe (14 file, 23 handler e la copertura); ogni chiamata ha utenti e deck privato nuovi, perché
> alcune cancellano o spostano. Nessun buco trovato. Controllato che il test morda: fingendo che un altro utente possa
> usare l'API di un deck privato, falliscono le 5 righe interessate.


### Task 17: End-to-end

**Files:**
- Create: `tests/e2e/deck.spec.ts`
- Modify: `tests/e2e/global-setup.ts` (`TAPPED_FAKE_OAUTH=1` al server)

- Scenari: accesso con il provider finto e uscita; nuovo deck, aggiunta dalla ricerca dell'editor e da "Aggiungi a un
  deck" nei risultati, quantità, sideboard; import da testo con una riga non riconosciuta; deck pubblico aperto in un
  contesto senza sessione (nessun pulsante Modifica, nessun cookie impostato); deck privato 404 per un secondo utente;
  export Arena; cancellazione dell'account e deck pubblico 404.

- [x] **Step 1:** scrivi gli scenari. `pnpm test:e2e`. Atteso: PASS (anche gli scenari della fase 1–3).
- [x] **Step 2:** commit `test(e2e): account e deck`.

> **Fatto.** Quattro scenari in `tests/e2e/deck.spec.ts` (accesso e uscita dall'intestazione; deck dall'editor
> e dal "+" dei risultati; import con una riga sconosciuta; deck privato 404 per un altro utente, pubblico senza
> cookie per un ospite, export Arena, cancellazione dell'account). Due scoperte: **adapter-node 6 non legge più
> `ORIGIN`** e, senza un header del protocollo, tratta ogni richiesta come https; negli e2e (http) il ritorno OAuth e
> il controllo CSRF dei form fallivano. Il server di prova legge il protocollo da `PROTOCOL_HEADER=x-e2e-proto`, che
> Playwright manda sempre. E l'editor aggiungeva le carte con la stampa mostrata nei risultati invece che senza
> stampa (la più economica): corretto. Il test della privacy ora cerca "no tracking cookies" (con l'accesso attivo il
> testo cambia).


### Task 18: Deploy e documentazione

**Files:**
- Modify: `deploy/docker-compose.prod.yml`, `deploy/.env.example`, `docs/deploy.md`, `README.md`

- Variabili di §11 all'`app` con `:-` vuoto; mai `TAPPED_FAKE_OAUTH`. `docs/deploy.md`: creare l'app OAuth su Google
  Cloud (schermata di consenso pubblicata, scope `openid profile`, URL di ritorno) e su Discord (redirect, scope
  `identify`); come rendere privato un deck dal database; cancellazione da ripetere dopo un ripristino da backup.

- [x] **Step 1:** aggiorna i file; `docker compose -f deploy/docker-compose.prod.yml config` (con un `IMAGE_TAG` di
  prova) non dà errori.
- [x] **Step 2:** `pnpm check && pnpm lint && pnpm test && pnpm test:int && pnpm test:e2e`. Atteso: tutto PASS.
- [x] **Step 3:** commit `chore(deploy): account e deck`.

---

> **Fatto, 2026-10-28. Tappa A completa.** Variabili `GOOGLE_*`/`DISCORD_*` nel compose e negli esempi di `.env`;
> `ORIGIN` tolta dal compose (adapter-node 6 non la legge). Gli URL di ritorno OAuth si costruiscono da
> `PUBLIC_SITE_URL`, il provider finto torna al server che ha ricevuto la richiesta. `docs/deploy.md`: app OAuth
> su Google Cloud e Discord, prova in locale col provider finto, deck da rendere privato, cancellazione da ripetere
> dopo un ripristino. Un test controlla che deploy e workflow non accendano mai i provider finti. Deviazioni nella
> specifica (§14). Verifica finale: 698 unit, 218 integrazione, 22 e2e, `check` e `lint` puliti.


## Copertura della specifica (tappa A)

| Specifica | Task |
|---|---|
| §4.1 provider | 1 |
| §4.2 flusso | 4 |
| §4.3 sessioni, cache | 3, 15 |
| §4.4 nome e provider | 4, 5 |
| §4.5 sicurezza | 3, 4, 10, 16 |
| §5.1 database | 2 |
| §6.1 pagine | 5, 11, 13 |
| §6.2 editor, aggiungi a un deck | 13, 14 |
| §6.3 import/export | 9, 11 |
| §6.4 vista | 11 |
| §6.5 statistiche e legalità | 7, 8, 11 |
| §6.6 pagina pubblica, sitemap | 11, 12 |
| §6.7 API | 10 |
| §6.8 limiti | 10 |
| §8 export e cancellazione | 5 |
| §9 privacy | 6 |
| §10 test | ogni task, 16, 17 |
| §11 deploy | 18 |
