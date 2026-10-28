# Tapped fase 4, tappa B — Piano di implementazione

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** tenere la propria collezione su Tapped: importarla dalle app più usate, vederne il valore, cercarci dentro con
la sintassi di sempre, aggiornarla dalla scheda carta e sapere, per ogni deck, quali carte mancano e quanto costano.

**Architecture:** una tabella `collection_items` (una riga per stampa, finitura, lingua e condizione) accanto a quelle
della tappa A, sempre filtrata per utente. Il CSV si legge con un parser nostro e si riconosce dalle colonne, con alias
per ogni app (`src/lib/collection/`, TypeScript puro); le righe si risolvono sull'indice (Scryfall ID, set e numero,
nome del set, nome della carta) in `src/lib/server/collection/`. L'indice impara i prezzi foil e le finiture di ogni
stampa. Le pagine riusano la ricerca della fase 1 come filtro sulle righe possedute; deck e risultati ricevono dal
server le copie possedute per carta.

**Tech Stack:** quello della tappa A. Nessuna dipendenza nuova (il CSV si legge a mano: virgolette, a capo dentro i
campi, BOM, `sep=,`).

**Spec:** `docs/superpowers/specs/2026-10-28-tapped-fase4-account-deck-collezione-design.md`, tappa B (§3, §5.2, §7,
le aggiunte a §8–§11) e le deviazioni della tappa A (§14). Chi esegue legge sia questo piano sia la specifica. Dove la
specifica fissa un valore, vale la specifica.

## Global Constraints

- Ogni lettura o modifica della collezione filtra per `user_id` nella stessa query; la collezione di un altro utente non
  è mai leggibile, neanche in parte (né conteggi, né segni nei risultati).
- Nessuna chiave esterna verso `oracle_cards` o `printings` (come i deck).
- `src/lib/collection/**` è TypeScript puro, come `src/lib/deck/**`.
- Un import si salva tutto o niente (una transazione), a blocchi per non superare i limiti dei parametri di Postgres.
- I file caricati non si salvano su disco: si leggono in memoria e si scartano.
- Testi solo da Paraglide, in italiano e inglese.

## Review Focus

1. **Riconoscimento dei CSV:** ogni app con un file d'esempio reale; colonne in qualsiasi ordine; valori di lingua,
   condizione e finitura mappati, gli sconosciuti con un avviso. Test nei Task 1, 2, 5.
2. **Import:** Aggiungi somma, Sostituisci svuota; tutto in una transazione; limiti (10 MB, 100.000 righe, 30 import
   l'ora); nessuna riga persa in silenzio. Test nei Task 6, 7.
3. **Permessi:** le route nuove entrano nella tabella del test dei permessi della tappa A. Task 13.
4. **Valore:** prezzo della finitura giusta; le condizioni non cambiano il prezzo e la pagina lo dice. Test nei Task 3, 8.
5. **Carte mancanti:** copie possedute di qualsiasi stampa contro quelle richieste da tutti i riquadri tranne il
   maybeboard; le terre base non mancano mai. Test nel Task 11.

---

## Mappa dei file

```
tests/fixtures/collection/            un CSV d'esempio per app: manabox.csv, moxfield.csv, archidekt.csv,
                                      deckbox.csv, dragonshield.csv (+ README con la provenienza)
src/lib/collection/                   puro, server e browser
  csv.ts             parser CSV (RFC 4180, BOM, sep=, delimitatore , o ;)
  formats.ts         riconoscimento dell'app dalle colonne, alias, mappe di lingua/condizione/finitura
  types.ts           Finish, Condition, CollectionRowInput
src/lib/server/index/build.ts         IndexedPrinting: cmFoil, ctFoil, finishes
src/lib/server/db/tables.ts           collection_items (+ migrazione 0008)
src/lib/server/collection/
  resolve.ts         dalle righe del CSV alle stampe dell'indice
  repo.ts            CRUD, conteggi per carta, import Aggiungi/Sostituisci, svuota, limiti
  value.ts           prezzo di una riga e totali
  export.ts          CSV Tapped e Moxfield
src/lib/server/api/me.ts              + handler della collezione
src/routes/api/me/collection/...      riga, import (anteprima e salvataggio), svuota
src/routes/collection/+page.(server.ts|svelte), src/routes/collection/import/*, src/routes/collection/export/+server.ts
src/lib/ui/CollectionBox.svelte       riquadro "Nella collezione" della scheda carta
src/lib/ui/MissingCards.svelte        "Mancano N carte" nella vista e nell'editor del deck
```

---

## Milestone A — Formati e dati

### Task 1: File d'esempio e parser CSV

**Files:**
- Create: `tests/fixtures/collection/*.csv`, `tests/fixtures/collection/README.md`, `src/lib/collection/csv.ts`
- Test: `tests/unit/collection/csv.test.ts`

- **File d'esempio reali.** Le intestazioni delle cinque app non hanno una documentazione ufficiale completa (ricerca del
  2026-10-28: per ManaBox e Moxfield ci sono intestazioni di terze parti, per Archidekt, Deckbox e Dragon Shield no).
  Per ogni app serve un export vero di poche carte, con almeno una foil, una non inglese, una non Near Mint e una carta
  a due facce: **chiederlo al proprietario** (che può esportare la sua collezione o una di prova) e anonimizzarlo
  (cartelle, tag, prezzi d'acquisto, date). Le app che mancano si scrivono dalle intestazioni note e il README lo dice,
  con l'elenco da verificare appena arriva un file vero:
  - ManaBox: `Name,Set code,Set name,Collector number,Foil,Rarity,Quantity,ManaBox ID,Scryfall ID,Purchase price,
    Misprint,Altered,Condition,Language,Purchase price currency`;
  - Moxfield: **non esporta un CSV** (verificato dal proprietario il 2026-10-28) ma una lista di testo, quella dei deck:
    `1 Impact Tremors (FDN) 717 *F*` (`*F*` foil, `*E*` etched). Il file d'esempio vero è
    `tests/fixtures/collection/moxfield.txt` (100 righe): sui dati completi del 2026-10-28 tutte e 100 trovano carta e
    stampa esatta, comprese The List (`PLST BFZ-164`), le promo con lettera (`4p`, `76s`, `114d`) e i nomi con una sola
    barra (`Drowner of Truth / Drowned Jungle`). Le colonne CSV `Count,Tradelist Count,Name,Edition,Condition,
    Language,Foil,Tags,Last Modified,Collector Number,Alter,Proxy,Purchase Price` restano solo per l'export verso
    Moxfield, che le importa;
  - Deckbox: `Count,Tradelist Count,Name,Edition,Edition Code,Card Number,Condition,Language,Foil,Signed,Artist Proof,
    Altered Art,Misprint,Promo,Textless,My Price` (le colonne extra dipendono dalle scelte nell'export);
  - Dragon Shield: prima riga `sep=,`, poi `Folder Name,Quantity,Trade Quantity,Card Name,Set Code,Set Name,
    Card Number,Condition,Printing,Language,Price Bought,Date Bought`;
  - Archidekt: colonne scelte dall'utente all'export; almeno `Quantity,Name,Finish,Condition,Language,Edition Code,
    Collector Number,Scryfall ID`.
- Parser: `parseCsv(text): { header: string[]; rows: string[][] }`; virgolette doppie con `""`, a capo dentro i campi,
  BOM, riga `sep=X`, delimitatore `,` o `;` (scelto dalla prima riga), righe vuote saltate, righe con colonne in meno
  completate con stringhe vuote. Niente librerie.

- **Export veri arrivati (2026-10-28):** oltre alla lista Moxfield, due export di **deck** dal proprietario:
  `archidekt.csv` è un CSV **senza intestazione** (`quantità,nome`), `deckbox.csv` ha `Count,Name,Section`. Sui dati
  completi tutte le righe trovano la carta. ManaBox (solo mobile) e Dragon Shield non li usa nessuno: niente file veri,
  colonne dalle intestazioni note; il riconoscimento per alias li legge comunque. Il riconoscimento deve quindi gestire
  anche il CSV senza intestazione (prima riga con un intero e un nome) e ignorare `Section` nella collezione.
- **Import dei deck da CSV:** gli stessi due file sono export di deck, e oggi l'import dei deck della tappa A li rifiuta
  (riga `1,Abrade` → errore di sintassi). Nel Task 2 l'import dei deck accetta anche questi CSV: `Section`
  `main`/`sideboard`/`maybeboard`/`commander` decide il riquadro.
- **Liste di testo:** l'import della collezione accetta anche una lista come quella dei deck (Moxfield, Arena, lista
  semplice): `parseDeckText` legge già set, numero e ora `*F*`/`*E*`; lingua inglese e Near Mint, i riquadri si
  ignorano (tutto va in collezione). Il formato si riconosce dal contenuto: se la prima riga non vuota è una riga di
  carta (`<quantità> <nome>`), è una lista; altrimenti CSV.

- [x] **Step 1:** chiedi i file al proprietario; prepara le fixture e il README.
- [x] **Step 2:** test del parser che falliscono (casi sopra, un campo con virgola e virgolette, `\r\n`).
- [x] **Step 3:** implementa. `pnpm test -- collection`. Atteso: PASS.
- [x] **Step 4:** commit `feat(collection): file d'esempio e parser CSV`.

> **Fatto.** Parser in `06fca3f`, lista Moxfield e `*F*`/`*E*` in `2ab2aed`, export di Archidekt e Deckbox in questo
> commit. File in minuscolo (`archidekt.csv`, `deckbox.csv`).

### Task 2: Riconoscimento dei formati

**Files:**
- Create: `src/lib/collection/types.ts`, `src/lib/collection/formats.ts`
- Test: `tests/unit/collection/formats.test.ts`

**Interfaces:**

```ts
export type Finish = 'nonfoil' | 'foil' | 'etched';
export type Condition = 'M' | 'NM' | 'SP' | 'MP' | 'PL' | 'PO';
export type CsvApp = 'tapped' | 'manabox' | 'moxfield' | 'archidekt' | 'deckbox' | 'dragonshield' | 'generic' | 'text';
export interface CollectionRowInput {
	line: number;                 // riga del file (1 = intestazione)
	quantity: number;
	name?: string; scryfallId?: string; setCode?: string; setName?: string; cn?: string;
	finish: Finish; lang: string; condition: Condition;
	warnings: Array<'lang' | 'condition' | 'finish'>;
}
export function detectApp(header: string[]): CsvApp | null;   // null: mancano le colonne minime
export function readRows(app: CsvApp, header: string[], rows: string[][]):
	{ rows: CollectionRowInput[]; errors: Array<{ line: number; code: 'quantity' | 'no-card' }> };
```

- Colonne per **alias** senza maiuscole né spazi in eccesso (quantità: `Quantity`, `Count`, `Qty`; nome: `Name`, `Card
  Name`; codice del set: `Set code`, `Edition Code`, `Set Code`; nome del set: `Set name`, `Set Name`, `Edition Name`;
  numero: `Collector number`, `Collector Number`, `Card Number`; `Scryfall ID`; finitura: `Foil`, `Finish`,
  `Printing`; `Language`; `Condition`). `Edition` è il codice in Moxfield e il nome in Deckbox: si decide dall'app
  riconosciuta. L'app conta solo per il messaggio dell'anteprima e per i casi come `Edition`; un CSV con le colonne
  minime (quantità e nome, o Scryfall ID) e un'intestazione sconosciuta è `generic`.
- Colonne minime: quantità, e Scryfall ID oppure nome. Senza: `detectApp` restituisce `null` e l'errore elenca le colonne
  attese (§13 della specifica).
- Mappe: lingue (codici Scryfall `en`, `it`, `ja`, `zhs`, `zht`… dai nomi inglesi, dai codici ISO e dai codici di
  CardTrader); condizioni (`M`, `Mint`, `NM`, `Near Mint`, `near_mint`, `NearMint`, `EX`/`Excellent` → SP, `LP`,
  `Lightly Played`, `light_played`, `Good (Lightly Played)` → SP, `MP`, `Moderately Played`, `Played`, `HP`,
  `Heavily Played` → PL, `DMG`, `Damaged`, `Poor` → PO); finiture (`foil`, `Foil`, `true`, `yes`, `etched`, `Etched`,
  `normal`, vuoto → nonfoil). Valore sconosciuto: default (inglese, NM, nonfoil) e un avviso sulla riga.
- Quantità non intera, zero o oltre 9999: errore di riga `quantity`.

- Il formato `text` passa da `parseDeckText` (Task 1) e diventa `CollectionRowInput` con nome, set, numero e finitura.

- [x] **Step 1:** test che falliscono, uno per fixture (app riconosciuta, righe lette come atteso) più colonne in ordine
  diverso, intestazione sconosciuta, valori sconosciuti con avviso, `generic`, una lista di testo (`moxfield.txt`).
- [x] **Step 2:** implementa. `pnpm test -- collection`. Atteso: PASS.
- [x] **Step 3:** commit `feat(collection): riconoscimento dei CSV delle app`.

> **Fatto.** `readCollectionFile(text)` (`src/lib/collection/formats.ts`) al posto di `detectApp` + `readRows`:
> legge CSV con intestazione (colonne per alias, in qualsiasi ordine), CSV senza intestazione (`quantità,nome`) e
> liste di testo; un CSV con colonne sconosciute restituisce l'elenco delle colonne. `Edition` si decide dal valore
> (codice o nome del set). `FileFormat` ha anche `headerless` e `text`; `Section` diventa `board`. L'import dei
> deck usa lo stesso lettore (`src/lib/deck/file-import.ts`): il CSV di Archidekt va nel mazzo, quello di Deckbox in
> mazzo e sideboard. File d'esempio scritti a mano per ManaBox e Dragon Shield (carte delle fixture `mini`).


### Task 3: Prezzi foil e finiture nell'indice

**Files:**
- Modify: `src/lib/query/types.ts` (`IndexedPrinting`), `src/lib/server/index/build.ts` (`loadIndex`, `toIndexedPrinting`)
- Test: `tests/unit/index/build.test.ts`, `tests/int/index.test.ts` (estendere)

- `cmFoil` (`low_foil` della price guide, euro) e `ctFoil` (minimo CardTrader foil della stampa) accanto a `cm` e `ct`,
  che restano "normale, altrimenti foil" come oggi (la ricerca non cambia). `finishes: Finish[]` dalla colonna
  `printings.finishes`.
- Memoria: misurare l'heap dell'indice prima e dopo con i dati veri (fase 2: picco ~1,7 GB); se cresce più del 5%, le
  finiture diventano una bitmask.

- [x] **Step 1:** test che falliscono (stampa solo foil, solo normale, entrambe; finiture).
- [x] **Step 2:** implementa; misura l'heap in locale (`deploy/measure-p95.ts` o un caricamento con
  `--expose-gc`). `pnpm test -- index && pnpm test:int index`. Atteso: PASS.
- [x] **Step 3:** commit `feat(index): prezzi foil e finiture delle stampe`.

> **Fatto.** `cmFoil` (`low_foil` della price guide) e `ctFoil` (minimo CardTrader foil) accanto a `cm` e `ct`, che
> non cambiano; `finishes` con un array condiviso per combinazione. Heap dell'indice sui dati veri (547.000 stampe):
> da 644 a 664 MB, +3,1%.


### Task 4: Tabella della collezione

**Files:**
- Modify: `src/lib/server/db/tables.ts`; migrazione generata `pnpm db:generate --name=collection`
- Test: `tests/int/collection-schema.test.ts`

- Colonne di §5.2; `CHECK` su `finish`, `condition`, `quantity` (1–9999) e `lang` (`^[a-z]{2,3}$`); `UNIQUE (user_id,
  printing_id, finish, lang, condition)`; indice `(user_id, oracle_id)`; cascata da `users`; nessuna chiave verso le
  carte.

- [x] **Step 1:** test che falliscono (colonne, vincoli, unicità, cascata, sopravvivenza a `DELETE FROM printings`).
- [x] **Step 2:** schema e migrazione. `pnpm test:int collection-schema`. Atteso: PASS.
- [x] **Step 3:** commit `feat(db): collezione`.

---

> **Fatto.** Migrazione `0008_collection.sql`; `CHECK` anche sulla lingua (`^[a-z]{2,3}$`, i codici di Scryfall).
> Applicata anche al database di sviluppo.


## Milestone B — Server

### Task 5: Dalle righe del CSV alle stampe

**Files:**
- Create: `src/lib/server/collection/resolve.ts`
- Test: `tests/unit/collection/resolve.test.ts` (indice `mini`)

**Interfaces:**

```ts
export interface ResolvedItem { oracleId: string; printingId: string; cardName: string; finish: Finish; lang: string; condition: Condition; quantity: number; line: number }
export function resolveRows(index: SearchIndex, rows: CollectionRowInput[]): {
	items: ResolvedItem[];
	errors: Array<{ line: number; code: 'not-found' }>;
	warnings: Array<{ line: number; code: 'lang' | 'condition' | 'finish' | 'printing-guessed' | 'finish-unavailable' }>;
};
```

- Ordine: Scryfall ID (anche di una stampa in un'altra lingua: si prende quella, e la lingua della riga vince); set e
  numero; nome del set (mappa nome → codice dai set dell'indice, senza maiuscole e accenti) e numero; nome della carta
  (con `names.ts` della tappa A) e la stampa più recente non digitale (`printing-guessed`).
- Stampa nella lingua della riga se esiste nello stesso set e numero (come in fase 2), altrimenti quella trovata.
- Finitura che la stampa non ha (foil di una stampa solo normale): si tiene quella che ha, con l'avviso
  `finish-unavailable`.
- Righe uguali (stessa stampa, finitura, lingua, condizione) si sommano.

- [x] **Step 1:** test che falliscono per ogni via di risoluzione, lingua, finitura, somme, carte sconosciute.
- [x] **Step 2:** implementa. `pnpm test -- collection`. Atteso: PASS.
- [x] **Step 3:** commit `feat(collection): risoluzione delle righe importate`.

> **Fatto.** `resolveRows(index, rows, context)`: il server passa le stampe degli Scryfall ID del file e i codici dei set
> per nome (letti dal database: una mappa di 547.000 id nell'indice costerebbe memoria). `findCard` estratta da
> `names.ts`. Indovinando la stampa dal solo nome si preferisce quella con la finitura della riga (una carta normale
> non finisce su un Secret Lair solo foil). Sui dati veri: Moxfield 100/100 senza avvisi; Archidekt 96/96 e Deckbox
> 38/38 con il solo avviso "stampa scelta" (non hanno set).


### Task 6: Repository della collezione e valore

**Files:**
- Create: `src/lib/server/collection/repo.ts`, `src/lib/server/collection/value.ts`,
  `src/lib/server/collection/limits.ts`
- Test: `tests/int/collection-repo.test.ts`, `tests/unit/collection/value.test.ts`

**Interfaces:**

```ts
export function setItem(db: Db, userId: string, item: ItemKey & { quantity: number; oracleId: string; cardName: string }, opts?: { add?: boolean }): Promise<{ result: 'ok'; quantity: number } | { result: 'limit' }>;
export function listItems(db: Db, userId: string): Promise<CollectionItemRow[]>;
export function itemsOfOracle(db: Db, userId: string, oracleId: string): Promise<CollectionItemRow[]>;
export function ownedCounts(db: Db, userId: string, oracleIds?: string[]): Promise<Map<string, number>>; // copie per carta
export function importItems(db: Db, userId: string, items: ResolvedItem[], mode: 'add' | 'replace'): Promise<'ok' | 'limit'>;
export function clearCollection(db: Db, userId: string): Promise<number>;
export function itemValue(index: SearchIndex, item: ItemKey): { cm: number | null; ct: number | null };
export function collectionTotals(index: SearchIndex, items: CollectionItemRow[]): { copies: number; cards: number; cm: number; ct: number; missingPrice: number };
```

- Import in una transazione: con `replace` prima `DELETE`; poi `INSERT … ON CONFLICT (…) DO UPDATE SET quantity =
  least(9999, collection_items.quantity + excluded.quantity)` a blocchi di 1000 righe. Il limite di 100.000 righe si
  controlla dentro la transazione, dopo l'inserimento (se superato, rollback e `limit`).
- Valore (§7.2): `cm`/`cmFoil` e `ct`/`ctFoil` della stampa secondo la finitura (etched usa i prezzi foil); senza `ct`
  nella stampa della lingua, il minimo della stessa finitura tra le stampe dello stesso set e numero.

- [x] **Step 1:** test che falliscono: proprietario (nessuna funzione tocca righe altrui), add con somma, set a 0 toglie,
  import add e replace, rollback oltre il limite, conteggi per carta, svuota; valore per finitura e lingua, totali.
- [x] **Step 2:** implementa. `pnpm test:int collection-repo && pnpm test -- collection`. Atteso: PASS.
- [x] **Step 3:** commit `feat(collection): repository e valore`.

> **Fatto.** Ogni modifica blocca la riga dell'utente (somme e limiti giusti con richieste parallele). Un import
> che porta oltre una quantità di 9999 la tronca invece di rifiutarla; oltre 100.000 righe non salva nulla. Il valore
> foil vale anche per etched (la price guide non li distingue). `ct` delle righe non foil è quello della fase 2
> ("normale, altrimenti foil").


### Task 7: API interna ed export

**Files:**
- Modify: `src/lib/server/api/me.ts`
- Create: `src/routes/api/me/collection/items/+server.ts` (PUT), `src/routes/api/me/collection/import/+server.ts`
  (POST multipart: `file`, `mode`, `confirm`), `src/routes/collection/export/+server.ts` (GET `?format=tapped|moxfield`),
  `src/lib/server/collection/export.ts`
- Test: `tests/int/api-collection.test.ts`, `tests/unit/collection/export.test.ts`

- `PUT /api/me/collection/items` `{ printingId, finish, lang, condition, quantity, add? }`: la carta si ricava dalla
  stampa sull'indice (mai dal client); finitura che la stampa non ha → 400.
- Import: senza `confirm` restituisce l'anteprima (app riconosciuta, righe, copie, avvisi, errori con numero di riga);
  con `confirm=1` salva (Aggiungi o Sostituisci) e restituisce lo stesso riepilogo. File oltre 10 MB → 413; il limite di
  30 import l'ora per utente è quello dei deck (`allowImport`), contato solo sui salvataggi.
- Export: Tapped (`Quantity,Name,Set code,Collector number,Finish,Language,Condition,Scryfall ID`) e Moxfield (le colonne
  del Task 1, `Edition` = codice del set, condizioni e lingue nei loro nomi). L'export Tapped riletto dall'import dà la
  stessa collezione (test).
- `BODY_SIZE_LIMIT` di adapter-node è 512 KB di default: va alzato a 11 MB (Task 14) e la route rifiuta da sé oltre 10
  MB.

- [x] **Step 1:** test che falliscono: sessione (401), anteprima senza salvare, salvataggio add/replace, file troppo
  grande, 31° import, export con `Content-Disposition` e andata e ritorno.
- [x] **Step 2:** implementa. `pnpm test:int api-collection && pnpm test -- collection`. Atteso: PASS.
- [x] **Step 3:** commit `feat(collection): API interna, import ed export`.

---

> **Fatto.** Il servizio `importCollection` (`src/lib/server/collection/import.ts`) serve sia l'API sia la pagina del
> Task 8; legge dal database solo le stampe degli Scryfall ID del file e i nomi dei set. L'anteprima dà conteggi e al
> massimo 200 errori e avvisi, mai l'elenco delle righe. L'API della riga vuole anche `oracleId` e controlla che la
> stampa sia di quella carta e abbia la finitura. `DELETE /api/me/collection` svuota. Le route nuove sono già nel
> test dei permessi (anticipato dal Task 13: il test falliva da solo, come previsto).


## Milestone C — Pagine

### Task 8: Pagina della collezione e import

**Files:**
- Create: `src/routes/collection/+page.server.ts`, `src/routes/collection/+page.svelte`,
  `src/routes/collection/import/*`, `src/lib/ui/CollectionList.svelte`
- Modify: messaggi; `UserMenu.svelte` (voce "Collezione")
- Test: `tests/int/collection-pages.test.ts`

- `/collection` (§7.1): totali (copie, carte diverse, valore Cardmarket e CardTrader, "le condizioni non cambiano il
  prezzo"); barra di ricerca con la sintassi della fase 1 che **filtra le righe possedute** (`parse` + `compileQuery`
  della fase 1 su carta e stampa della riga; errori e avvisi come nella ricerca); ordinamento per nome, set, valore,
  data; 100 righe per pagina; vista a lista (quantità, nome, set e numero, finitura, lingua, condizione, prezzo, +/−) o
  a immagini; "Importa", "Esporta" (due formati), "Svuota" (con conferma). Vuota: un invito a importare.
- `/collection/import`: scelta del file (`<input type=file accept=".csv,text/csv">`), Aggiungi/Sostituisci,
  "Anteprima" e poi "Importa"; funziona senza JavaScript (form action con `enctype=multipart/form-data`), con l'API del
  Task 7 dietro. Anteprima: app riconosciuta, copie per esito, primi 50 avvisi ed errori con numero di riga.
- Con l'indice in caricamento: stato `loading` come le altre pagine.

- [x] **Step 1:** test che falliscono: senza sessione → login; filtro con una query (`t:creature`, `c:r`, `s:fdc`);
  query non valida → errore e nessuna riga; paginazione; svuota; anteprima e import da una fixture.
- [x] **Step 2:** implementa; prova nel browser con il provider finto e le fixture, a 1280 e 390 px. `pnpm test:int
  collection-pages && pnpm check`. Atteso: PASS.
- [x] **Step 3:** commit `feat(collection): pagine della collezione e dell'import`.

> **Fatto** (`8680fa0`). Il filtro usa `parse` + `compileQuery` della fase 1 su carta e stampa di ogni riga
> (`src/lib/server/pages/collection.ts`); i totali sono sempre quelli dell'intera collezione. Import: dopo
> l'anteprima il file resta scelto (`use:enhance` con `reset: false`). Provato nel browser sull'utente di prova con
> la lista Moxfield vera: 100 copie, filtro `t:land` (34 righe), telefono senza sforamenti.


### Task 9: "Nella collezione" nella scheda carta

**Files:**
- Create: `src/lib/ui/CollectionBox.svelte`
- Modify: `src/routes/card/[set]/[number]/[[lang]]/+page.server.ts` e `+page.svelte`, messaggi
- Test: `tests/int/card-page.test.ts` (estendere)

- Con una sessione il load aggiunge le righe dell'utente di quella carta (`itemsOfOracle`), divise tra "questa stampa" e
  "altre stampe" (con il link). Riquadro: righe della stampa con +/−; "Aggiungi" con finitura (solo quelle della
  stampa), lingua (quella della pagina) e condizione (NM) precompilate. Salvataggio ottimistico come l'editor dei deck.
- Senza sessione nulla cambia (e la risposta resta pubblica e senza cookie).

- [x] **Step 1:** test che falliscono: load con e senza sessione; righe di un altro utente mai incluse.
- [x] **Step 2:** implementa; prova nel browser. `pnpm test:int card-page`. Atteso: PASS.
- [x] **Step 3:** commit `feat(collection): la collezione nella scheda carta`.

> **Fatto** (`d1f2bec`). Il load della scheda carta aggiunge `collection` (righe di questa stampa e copie delle
> altre) solo con una sessione; il riquadro aggiorna le righe dalla risposta dell'API.


### Task 10: Segno sulle carte possedute nei risultati

**Files:**
- Modify: `src/routes/search/+page.server.ts`, `src/routes/sets/[code]/+page.server.ts`, i componenti dei risultati,
  messaggi
- Test: `tests/int/routes.test.ts` o un file nuovo

- Con una sessione, il load passa `owned: Record<oracleId, copie>` solo per le carte della pagina (`ownedCounts` con gli
  id della pagina). Un segno discreto (es. "×3" nell'angolo dell'immagine, nella riga del testo e della vista divisa)
  con un `title` accessibile ("Ne hai 3").

- [x] **Step 1:** test che falliscono: con sessione i conteggi delle sole carte della pagina; senza sessione nessun
  campo; mai conteggi di un altro utente.
- [x] **Step 2:** implementa; prova nel browser. Atteso: PASS.
- [x] **Step 3:** commit `feat(collection): carte possedute nei risultati`.

> **Fatto** (`fb2b199`). I componenti dei risultati leggono `page.data.owned` (ricerca ed espansioni lo passano);
> nella griglia "Ne hai N" sull'immagine, "×N" nella vista divisa.


### Task 11: Carte mancanti nei deck

**Files:**
- Create: `src/lib/deck/missing.ts` (puro), `src/lib/ui/MissingCards.svelte`
- Modify: load e pagina della vista del deck e dell'editor, `DeckList.svelte` (copie possedute per riga), messaggi
- Test: `tests/unit/deck/missing.test.ts`, `tests/int/deck-pages.test.ts` (estendere)

**Interfaces:**

```ts
export function missingCards(entries: DeckEntry[], owned: Record<string, number>):
	{ rows: Array<{ oracleId: string; name: string; needed: number; owned: number; missing: number; priceCm: number | null; priceCt: number | null }>;
	  copies: number; cm: number; ct: number; missingPrice: number };
```

- Solo per il proprietario del deck. Richieste = main + commander + side (il maybeboard no), per carta; possedute =
  copie di qualsiasi stampa e finitura (`ownedCounts`); le **terre base non mancano mai**; prezzo come §6.5 sulle sole
  copie mancanti.
- In testa alla vista e all'editor: "Mancano N carte, circa X €" con "Esporta le mancanti" (lista semplice `.txt`) e,
  aprendo l'elenco, ogni carta con i link d'acquisto della fase 2 (`shopLinks`, affiliati se configurati). Nella lista
  del deck, accanto alla quantità, le copie possedute con un segno quando non bastano.
- Nell'editor le copie possedute arrivano col load e non cambiano durante la modifica (si ricalcola solo il mancante).

- [x] **Step 1:** test che falliscono: somma tra riquadri, maybeboard escluso, terre base, prezzi, carte sconosciute;
  load solo per il proprietario (un visitatore di un deck pubblico non vede la collezione dell'autore).
- [x] **Step 2:** implementa; prova nel browser. Atteso: PASS.
- [x] **Step 3:** commit `feat(collection): carte mancanti nei deck`.

---

> **Fatto** (`567496f`). `shopLinks` spostata in `src/lib/shop-links.ts` (l'editor la usa nel browser); i link sono
> ricerche per nome (le mancanti valgono in qualsiasi stampa). `PUT .../cards` restituisce anche `owned`. Provando
> nel browser è emerso un dato: la price guide di Cardmarket può avere un `low` assurdo (Ajani Goldmane SLD 745:
> 5.000 € con trend 0), che finisce in deck e collezione quando la riga ha quella stampa.


## Milestone D — Chiusura

### Task 12: Dati dell'utente e privacy

**Files:**
- Modify: `src/lib/server/auth/users.ts` (`exportUser`), `src/routes/privacy/+page.svelte`, messaggi
- Test: `tests/int/account.test.ts` (estendere)

- L'export JSON (§8) aggiunge `collection` (stampa, set, numero, nome, finitura, lingua, condizione, quantità, date); la
  cancellazione è già in cascata (test). Privacy: la sezione Account cita la collezione; la pagina account dice che
  l'export la comprende.

- [x] **Step 1:** test che falliscono (export con la collezione, cancellazione che la svuota).
- [x] **Step 2:** implementa. `pnpm test:int account`. Atteso: PASS.
- [x] **Step 3:** commit `feat(account): la collezione nell'export e nella privacy`.

> **Fatto.** `collection` nell'export JSON con set e numero letti da `printings` (null se la stampa non c'è più);
> privacy, introduzione e testi della pagina account citano la collezione e dicono che i file importati non si
> conservano.


### Task 13: Permessi ed end-to-end

**Files:**
- Modify: `tests/int/permissions.test.ts` (cartelle `collection` e `api/me/collection` in `DIRS`, righe nuove)
- Create: `tests/e2e/collection.spec.ts`

- Permessi: il test della tappa A fallisce da solo finché le route nuove non hanno la loro riga; per la collezione
  "altro utente" significa che vede solo la propria (mai 404: la collezione è sempre "la mia").
- E2E: import di una fixture con anteprima e conferma; ricerca dentro la collezione; +/− dalla scheda carta; segno
  "possedute" nei risultati; un deck con carte mancanti e il loro export; svuota.

- [x] **Step 1:** righe dei permessi; scenari e2e. `pnpm test:int permissions && pnpm test:e2e`. Atteso: PASS.
- [x] **Step 2:** commit `test: permessi ed e2e della collezione`.

> **Fatto.** Le righe dei permessi erano già entrate con i Task 7–8 (il test falliva da solo a ogni route nuova).
> Uno scenario e2e (`tests/e2e/collection.spec.ts`): import ManaBox con anteprima, ricerca `t:creature` nella
> collezione, +1 dalla scheda carta, "Ne hai 6" nei risultati, deck con 2 carte mancanti e il loro export, svuota.


### Task 14: Deploy, documentazione, verifica finale

**Files:**
- Modify: `deploy/docker-compose.prod.yml` (`BODY_SIZE_LIMIT: 11M` all'`app`), `tests/e2e/global-setup.ts` (lo
  stesso), `docs/deploy.md`, `README.md`, specifica (§14 con le deviazioni della tappa B)

- [x] **Step 1:** aggiorna i file; `docker compose -f deploy/docker-compose.prod.yml config` (con un `IMAGE_TAG` di
  prova) non dà errori.
- [x] **Step 2:** `pnpm check && pnpm lint && pnpm test && pnpm test:int && pnpm test:e2e`. Atteso: tutto PASS.
- [x] **Step 3:** commit `chore(deploy): collezione`.

---

> **Fatto, 2026-10-28. Tappa B completa (e con lei la fase 4).** `BODY_SIZE_LIMIT: 11M` nel compose e negli e2e
> (un e2e prova un file da ~700 KB e uno da 11 MB, e che senza `Origin` il controllo CSRF di SvelteKit rifiuta
> l'upload). `docs/deploy.md` e README aggiornati; deviazioni nella specifica (§15). Nella verifica finale un e2e dei
> deck falliva a volte: l'editor contava una modifica come "in salvataggio" solo quando la richiesta partiva, quindi
> mostrava "Salvato" con modifiche ancora in coda. Ora conta dal clic. Verifica: 744 unit, 249 integrazione, 24 e2e
> (tre giri di fila), `check` e `lint` puliti.


## Copertura della specifica (tappa B)

| Specifica | Task |
|---|---|
| §5.2 database | 4 |
| §7.1 pagine | 8, 9, 10 |
| §7.2 valore | 3, 6, 8 |
| §7.3 import ed export CSV | 1, 2, 5, 6, 7, 8 |
| §7.4 deck e collezione | 11 |
| §7.5 limiti | 6, 7 |
| §8 export e cancellazione | 12 |
| §9 privacy | 12 |
| §10 test | ogni task, 13 |
| §11 deploy | 14 |
