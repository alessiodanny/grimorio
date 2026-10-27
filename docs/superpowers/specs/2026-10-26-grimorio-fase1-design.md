# Grimorio — Fase 1: ricerca carte veloce e multilingua

- **Data:** 2026-10-26
- **Stato:** in revisione
- **Nome del progetto:** "Grimorio" è un nome provvisorio, usato in tutto il documento finché non ne scegliamo uno definitivo.

## 1. Obiettivo

Costruire un motore di ricerca per carte di Magic: The Gathering, pubblico, che migliori Scryfall su tre punti:

1. **Velocità**: risultati in pochi millisecondi, anche con filtri complessi e regex.
2. **Multilingua**: nomi e testi stampati in tutte le lingue sono ricercabili; interfaccia in italiano e inglese.
3. **Interfaccia moderna**: tema scuro, vista divisa lista + anteprima, navigazione completa da tastiera, accento cromatico che segue i colori cercati.

La sintassi di ricerca è compatibile con quella di Scryfall, così chi la conosce non deve reimparare nulla.

### Roadmap complessiva (contesto)

Questo documento copre **solo la fase 1**. Le fasi successive avranno ciascuna la propria specifica.

| Fase | Contenuto |
|---|---|
| **1** | Import dati, database, motore di ricerca, pagine, design, deploy. Snapshot giornaliero dei prezzi Scryfall. |
| 2 | Raccolta prezzi da CardTrader (API ufficiale) e price guide Cardmarket. |
| 3 | Ricerca in linguaggio naturale: un LLM traduce la frase in sintassi, eseguita dal motore della fase 1. |
| 4 | Grafici prezzi, account utente, collezione e mazzi. |
| 5 | Riconoscimento della carta da foto. |

## 2. Decisioni chiave

| Tema | Decisione |
|---|---|
| Pubblico | Sito pubblico, senza account nella fase 1 |
| Linguaggio | TypeScript ovunque |
| Framework | SvelteKit (Svelte 5), `adapter-node` |
| Database | PostgreSQL 17, schema e migrazioni con Drizzle |
| Stile | Tailwind CSS |
| i18n interfaccia | Paraglide, prefisso URL `/it/` e `/en/` |
| Ricerca | Motore in memoria nel processo Node; Postgres è la fonte di verità |
| Sintassi | Compatibile Scryfall, più un pannello di filtri visuali che scrive la query |
| Lingue di ricerca | Tutte le lingue stampate |
| Immagini | Servite dal CDN di Scryfall, mai ospitate da noi |
| Hosting | Un VPS (circa 8 GB di RAM) con Docker Compose, Caddy, Cloudflare davanti |

## 3. Struttura del repository

Un unico progetto SvelteKit gestito con pnpm:

```
src/lib/query/          parser, AST, operatori: TypeScript puro, condiviso browser/server
src/lib/server/index/   costruzione ed esecuzione dell'indice in memoria
src/lib/server/db/      schema Drizzle, connessione, migrazioni
src/lib/ui/             componenti Svelte (barra di ricerca, lista, anteprima, pallini mana…)
src/routes/             pagine e API
worker/                 job di import giornaliero (eseguito con tsx)
tests/unit/             Vitest: parser, operatori, normalizzazione
tests/compat/           suite di compatibilità con Scryfall (fixture salvate)
tests/bench/            benchmark del motore di ricerca
tests/e2e/              Playwright
```

Il worker importa lo schema da `src/lib/server/db/`, così sito e worker condividono un'unica definizione del database.

## 4. Import dei dati

### 4.1 Sorgenti

Tutte da Scryfall. Ogni richiesta invia `User-Agent: Grimorio/<versione da package.json> (+<valore della variabile d'ambiente SCRYFALL_CONTACT>)` e `Accept: application/json`, come richiesto dalle linee guida dell'API. Il worker non parte se `SCRYFALL_CONTACT` non è impostata.

- `GET https://api.scryfall.com/bulk-data` → URL dei file:
  - **`oracle_cards`**: una voce per carta unica.
  - **`all_cards`**: ogni stampa in ogni lingua (oltre 2 GB).
  - **`rulings`**: ruling ufficiali.
- `GET https://api.scryfall.com/sets` → elenco espansioni (una sola richiesta).

### 4.2 Flusso del job

Il job gira una volta al giorno alle 04:00 UTC (cron nel container `worker`):

1. Crea una riga in `import_runs` con stato `running`.
2. Legge i metadati bulk. Se `updated_at` di tutti e tre i file è uguale a quello dell'ultimo import riuscito, chiude la riga con stato `skipped` ed esce.
3. Scarica i file su disco temporaneo e li legge **in streaming** (`stream-json`), senza mai caricarli interi in memoria.
4. Scrive in tabelle di staging (`*_staging`) con insert a lotti da 1.000 righe.
5. Durante la lettura di `all_cards`, per ogni stampa con almeno un prezzo non nullo accoda una riga per `price_snapshots` con la data UTC del giorno.
6. **Controllo di sanità**: se il numero di righe in `oracle_cards_staging` o `printings_staging` è inferiore di oltre il 5% rispetto alle tabelle attuali, annulla tutto e segna l'import come `failed`. Al primo import, con le tabelle vuote, il controllo viene saltato.
7. In un'unica transazione: rinomina le tabelle vere in `*_old`, rinomina le staging in vere ed elimina le `*_old`. Inserisce gli snapshot prezzi con `ON CONFLICT DO NOTHING`, così rieseguire il job nello stesso giorno non duplica nulla.
8. Esegue `NOTIFY cards_updated`.
9. Chiude `import_runs` con stato `succeeded` e i conteggi, poi invia un ping a healthchecks.io.

### 4.3 Errori

- Qualsiasi eccezione: transazione annullata, staging eliminate, `import_runs` in stato `failed` con il messaggio d'errore. I dati del giorno prima restano intatti.
- Nessun ping a healthchecks.io per 26 ore → email di avviso automatica (dead man's switch).
- Download: fino a 3 tentativi con backoff esponenziale prima di fallire.

## 5. Modello del database

Ogni tabella principale ha colonne tipizzate per ciò che serve a cercare e mostrare, più `data jsonb` con l'oggetto Scryfall completo.

### `oracle_cards`

| Colonna | Tipo | Note |
|---|---|---|
| `oracle_id` | uuid PK | |
| `name` | text | nome inglese; per carte multi-faccia `"Faccia A // Faccia B"` |
| `mana_cost` | text | nullable per carte multi-faccia (sta nelle facce) |
| `cmc` | numeric | |
| `type_line` | text | |
| `oracle_text` | text | nullable |
| `colors` | text[] | |
| `color_identity` | text[] | |
| `keywords` | text[] | |
| `power`, `toughness`, `loyalty`, `defense` | text | nullable; possono contenere `*` |
| `layout` | text | |
| `card_faces` | jsonb | nullable |
| `legalities` | jsonb | `{ formato: "legal" \| "not_legal" \| "banned" \| "restricted" }` |
| `reserved` | boolean | |
| `edhrec_rank` | integer | nullable |
| `data` | jsonb | |

### `printings`

| Colonna | Tipo | Note |
|---|---|---|
| `id` | uuid PK | id Scryfall della stampa |
| `oracle_id` | uuid FK → `oracle_cards` | indice |
| `set_code` | text | indice |
| `collector_number` | text | |
| `lang` | text | `en`, `it`, `de`, `ja`… |
| `rarity` | text | |
| `released_at` | date | |
| `artist` | text | nullable |
| `printed_name` | text | nullable (assente per l'inglese) |
| `printed_type_line` | text | nullable |
| `printed_text` | text | nullable |
| `image_uris` | jsonb | nullable; per multi-faccia stanno in `data.card_faces` |
| `finishes` | text[] | |
| `promo`, `digital`, `full_art`, `textless` | boolean | |
| `highres_image` | boolean | |
| `cardmarket_id`, `tcgplayer_id` | integer | nullable; chiavi per i prezzi nella fase 2 |
| `data` | jsonb | |

Indice unico su `(set_code, collector_number, lang)`.

### `sets`

`code` (PK), `name`, `set_type`, `released_at`, `card_count`, `icon_svg_uri`, `parent_set_code`, `data`.

### `rulings`

`id` (serial PK), `oracle_id` (indice), `source`, `published_at`, `comment`.

### `price_snapshots`

| Colonna | Tipo |
|---|---|
| `printing_id` | uuid |
| `date` | date |
| `eur`, `eur_foil`, `usd`, `usd_foil`, `usd_etched`, `tix` | numeric, nullable |

- PK `(printing_id, date)`.
- Partizionata per mese su `date` (`PARTITION BY RANGE`). Il worker crea in anticipo la partizione del mese successivo.
- Nessuna foreign key verso `printings`, perché le stampe vengono riscritte a ogni import. Lo storico deve sopravvivere anche se una stampa sparisce.

### `import_runs`

`id`, `started_at`, `finished_at`, `status` (`running` \| `succeeded` \| `failed` \| `skipped`), `bulk_updated_at` (jsonb, uno per file), `counts` (jsonb), `error` (text).

## 6. Motore di ricerca

Tre moduli indipendenti: **parser** → **operatori** → **indice ed esecuzione**.

### 6.1 Parser (`src/lib/query/`)

- TypeScript puro e senza dipendenze, per girare identico in browser e server.
- Recursive descent scritto a mano. Produce un AST con la posizione (`start`, `end`) di ogni nodo.

**Grammatica:**

```
query    := orExpr
orExpr   := andExpr ( "or" andExpr )*
andExpr  := unary ( unary )*              // AND implicito
unary    := "-" unary | primary
primary  := "(" orExpr ")" | term
term     := KEY OP value | "!" STRING | value   // value da solo = ricerca per nome
OP       := ":" | "=" | "!=" | "<" | "<=" | ">" | ">="
value    := WORD | STRING | REGEX
STRING   := '"' ... '"'
REGEX    := '/' ... '/'
```

- `or` non distingue maiuscole/minuscole. `and` esplicito è accettato e ignorato.
- **Errori di sintassi** (parentesi sbilanciate, stringa o regex non chiusa, operatore senza valore): il parser restituisce un errore con posizione e la ricerca non parte.
- **Errori di significato** (chiave sconosciuta, valore non valido per quella chiave): il termine viene ignorato, la ricerca parte con il resto e l'interfaccia mostra un avviso, come fa Scryfall. Le chiavi sconosciute ricevono un suggerimento ("forse intendevi `t:`?") calcolato con la distanza di Levenshtein sulle chiavi note.

### 6.2 Operatori (`src/lib/query/operators/`)

Ogni operatore è un file che esporta `{ keys, valueType, compile(op, value) → Predicate }`. `Predicate` è `(card: IndexedCard) => boolean`. Aggiungere un operatore significa aggiungere un file e registrarlo.

**Operatori della fase 1:**

| Chiavi | Significato | Note |
|---|---|---|
| *(parola libera)* | nome contiene | in tutte le lingue |
| `!"…"` | nome esatto | in tutte le lingue |
| `t`, `type` | riga del tipo contiene | inglese e tipi stampati |
| `o`, `oracle` | testo contiene | inglese e testi stampati; `~` è sostituito dal nome della carta; supporta `/regex/` |
| `c`, `color` | colori | `:` vale come `>=`; vedi 6.3 |
| `id`, `identity` | identità di colore | `:` vale come `<=`; vedi 6.3 |
| `mv`, `cmc`, `manavalue` | valore di mana | numerico; anche `even` e `odd` |
| `m`, `mana` | il costo contiene questi simboli | multinsieme: `m:rr` richiede almeno due {R}; accetta `{R}` e `r` |
| `pow`, `power` / `tou`, `toughness` / `loy`, `loyalty` | numerici | `*` vale 0 nei confronti |
| `r`, `rarity` | rarità | ordine `common < uncommon < rare < mythic < special < bonus`; basta che una stampa corrisponda |
| `s`, `set`, `e`, `edition` | in quell'espansione | basta che una stampa corrisponda |
| `f`, `format`, `legal` | legale nel formato | `legal` o `restricted` |
| `banned` / `restricted` | bandita / ristretta nel formato | |
| `k`, `keyword` | ha la parola chiave | |
| `a`, `artist` | artista contiene | qualsiasi stampa |
| `year` | anno di uscita | numerico; qualsiasi stampa |
| `lang` | stampata in quella lingua | `lang:any` per tutte |
| `eur`, `usd` | prezzo | numerico; stampa più economica, ultimo snapshot |
| `is` | proprietà | `commander`, `reserved`, `dfc`, `mdfc`, `split`, `adventure`, `permanent`, `spell`, `vanilla` |
| `order` | ordinamento | `name`, `mv`, `released`, `edhrec`, `rarity`, `color`, `power`, `toughness`, `set`, `eur`, `usd` |
| `dir` | direzione | `asc`, `desc` |
| `unique` | unità di risultato | `cards` (predefinito), `prints` |

Le regex sono eseguite con **RE2JS**, un port JavaScript di RE2 con tempo lineare garantito. Così nessuna regex può bloccare il server. Lunghezza massima della regex: 200 caratteri.

### 6.3 Colori

- I colori sono una maschera di 5 bit: W=1, U=2, B=4, R=8, G=16.
- **Valori accettati**: lettere (`wubrg`), nomi inglesi e italiani (`red`/`rosso`…), `c`/`colorless`/`incolore`, `m`/`multicolor`/`multicolore`.
- **Nomi di gilde e frazioni**: 10 coppie (`azorius`, `dimir`, `rakdos`, `gruul`, `selesnya`, `orzhov`, `izzet`, `golgari`, `boros`, `simic`) e 10 triple (`bant`, `esper`, `grixis`, `jund`, `naya`, `abzan`, `jeskai`, `sultai`, `mardu`, `temur`).
- **Semantica**:
  - `c:c` → maschera = 0 (terre comprese, come Scryfall); equivale a `c=c`. La suite di compatibilità conferma questo comportamento.
  - `c:m` → almeno due bit.
  - `c:rg` → `(mask & RG) == RG`; `c=rg` → `mask == RG`; `c<=rg` → `(mask & ~RG) == 0`.
  - `id` funziona allo stesso modo sulla maschera dell'identità di colore, ma `id:` vale `<=`.

### 6.4 Indice in memoria (`src/lib/server/index/`)

All'avvio il server legge Postgres e costruisce un array di `IndexedCard`, una per `oracle_id`:

- campi oracle normalizzati: nome, tipo, testo, maschere colori, `cmc`, P/T numerici, parole chiave, legalità;
- `localized`: array di `{ lang, name, typeLine, text }` deduplicato per lingua, preso dalle stampe non inglesi;
- `printings`: array compatto per stampa con `{ id, set, cn, lang, rarityRank, releasedYear, artist, eur, usd, imageRef, flags }`;
- `preferredPrinting`: la stampa da mostrare di default. È la più recente in inglese con `highres_image`, non promo e non solo digitale; se non esiste, la più recente qualsiasi.

**Normalizzazione dei testi:** NFKD, rimozione dei segni diacritici, minuscole, apostrofi tipografici convertiti in `'`. Si applica uguale ai dati e alla query.

**Ricarica:** su `LISTEN cards_updated`, il server costruisce un nuovo indice in background e poi sostituisce il riferimento in un colpo solo. Le richieste in corso finiscono sul vecchio indice. Nel frattempo la cache dei risultati viene svuotata.

**Memoria stimata:** 400-700 MB. Il VPS da 8 GB lascia ampio margine.

### 6.5 Ricerca multilingua e tolleranza ai refusi

- Parole libere e `!"…"` cercano nel nome inglese e in ogni `localized[].name`.
- Se una carta corrisponde tramite un nome localizzato in lingua X, il risultato mostra la stampa in lingua X: cerchi "Fulmine" e vedi la carta italiana.
- **Alfabeti latini, cirillico e greco:** corrispondenza per sottostringa sul testo normalizzato.
- **Giapponese, cinese e coreano:** corrispondenza per sottostringa sul testo originale, senza normalizzazione dei diacritici e senza fuzzy.
- **"Forse cercavi…":** se la query contiene solo parole libere e non trova risultati, calcoliamo la similarità a trigrammi sui nomi in alfabeto latino, con un indice di trigrammi costruito insieme all'indice principale. Proponiamo i primi 5 nomi con similarità ≥ 0,3.

### 6.6 Esecuzione

1. `parse(query)` → AST (o errore di sintassi).
2. `compile(AST)` → un unico `Predicate`, più le opzioni `order`, `dir` e `unique`.
3. Filtro sull'array delle carte. Con `unique:prints` si espandono le stampe che soddisfano i filtri a livello di stampa.
4. Ordinamento: predefinito per `name asc`, a parità di valore si ordina per nome.
5. Paginazione: 60 risultati per pagina.
6. **Cache LRU** di 1.000 voci, con chiave = query normalizzata + opzioni + pagina. Viene svuotata a ogni ricarica dell'indice.

**Obiettivi di prestazioni:**
- p95 sotto i 20 ms per una ricerca lato server, rete esclusa;
- TTFB della pagina risultati sotto i 200 ms dall'Europa.

## 7. Pagine e API

Tutte le pagine sono renderizzate lato server, poi idratate nel browser.

### 7.1 Pagine

| Percorso | Contenuto |
|---|---|
| `/[locale]` | Home: barra di ricerca grande, pannello filtri visuali, pallini mana, carta casuale, 6 query d'esempio |
| `/[locale]/search?q=&order=&dir=&unique=&page=&view=` | Risultati; vista predefinita `split` (vedi 8), alternative `grid` e `text` |
| `/[locale]/card/[set]/[number]` | Pagina carta (stampa inglese) |
| `/[locale]/card/[set]/[number]/[lang]` | Pagina carta in una lingua specifica |
| `/[locale]/sets` | Elenco espansioni raggruppate per anno |
| `/[locale]/sets/[code]` | Espansione: equivale a una ricerca `s:<code> order:set` |
| `/[locale]/syntax` | Guida alla sintassi |
| `/` | Reindirizza a `/it` o `/en` secondo `Accept-Language` (predefinito `/en`) |

**La pagina carta mostra:**
- immagine (con il pulsante per girare le carte bifronte);
- nome e testo nella lingua della stampa, con il testo oracle inglese a fianco;
- tutte le stampe (set, numero, rarità, lingua, prezzo EUR/USD dell'ultimo snapshot);
- legalità per formato;
- ruling;
- artista;
- link a Scryfall, Cardmarket e CardTrader.

**SEO:** `<title>` e meta description per carta, Open Graph con l'immagine della carta, `sitemap.xml` generata dall'indice per carte ed espansioni in entrambe le lingue, `hreflang` tra `/it` e `/en`.

### 7.2 API JSON

| Endpoint | Risposta |
|---|---|
| `GET /api/search?q=&order=&dir=&unique=&page=` | `{ total, page, hasMore, tookMs, warnings[], results[] }` oppure `400 { error: { message, start, end } }` |
| `GET /api/cards/[id]` | carta completa: oracle, stampe, ruling |
| `GET /api/autocomplete?q=` | fino a 10 nomi in tutte le lingue, con lingua di corrispondenza |

Rate limit: 120 richieste al minuto per IP, contate in memoria. Oltre il limite → `429` con `Retry-After`.

## 8. Design visivo

### 8.1 Direzione

- **Tema scuro** come unico tema della fase 1. Fondo `#141417`, superfici `#1E1E22`, bordi `#2C2C2A`, testo primario `#F1EFE8`, testo secondario `#B4B2A9`.
- **Vista divisa** come vista principale dei risultati:
  - a sinistra una lista densa: nome, costo di mana con simboli, P/T, tipo abbreviato, set;
  - a destra l'anteprima della carta selezionata: immagine, testo, prezzi, legalità.
  - Sotto i 900 px di larghezza la vista diventa una sola colonna, e toccare un risultato apre la pagina carta.
- **Viste alternative**: `grid` (immagini) e `text` (lista con testo completo), scelte da un selettore e salvate in `localStorage`.

### 8.2 Barra di ricerca

- Evidenziazione della sintassi mentre scrivi, con il parser condiviso: chiavi, operatori, colori, numeri e stringhe colorati in modo diverso.
- Errori di sintassi sottolineati in rosso con tooltip; avvisi in giallo.
- Autocompletamento di chiavi, valori noti (formati, set, colori, gilde) e nomi di carte.

### 8.3 Pallini mana

Sette filtri cliccabili sotto la barra: **W U B R G** (cerchi), **C** incolore (rombo argento), **M** multicolore (cerchio oro). Cliccarli aggiunge o rimuove termini `c:` nella query; la query resta sempre la fonte di verità.

### 8.4 Accento adattivo

Il colore d'accento (bordo della barra, logo, riga selezionata, focus) dipende dai filtri `c`/`id` della query.

| Filtro colore | Accento |
|---|---|
| nessuno | neutro `#888780` |
| W | crema `#E8DFC4` |
| U | blu `#378ADD` |
| B | prugna `#9A7FA3` |
| R | rosso `#E24B4A` |
| G | verde `#639922` |
| WU azorius | `#9CC3E8` |
| UB dimir | `#7F77DD` |
| BR rakdos | `#A3404A` |
| RG gruul | `#D85A30` |
| GW selesnya | `#A8C46A` |
| WB orzhov | `#C9C3B6` |
| UR izzet | `#C0559A` |
| BG golgari | `#7A7A3A` |
| RW boros | `#E07A3F` |
| GU simic | `#1D9E75` |
| 3+ colori o `M` | oro `#EF9F27` |
| C incolore | argento `#B4B2A9` |

- L'accento si calcola dai termini `c`/`id` **non negati**. Se c'è un solo valore di colore distinto (anche ripetuto), si usa la tabella. Se ce n'è più di uno, per esempio `c:r or c:u`, si usa il neutro.
- Ogni accento è verificato per contrasto ≥ 3:1 su `#141417`. Il testo sulle superfici d'accento usa la variante scura della stessa tinta.
- La transizione tra accenti dura 200 ms. Non c'è animazione se il sistema ha `prefers-reduced-motion`.

### 8.5 Tastiera

| Tasto | Azione |
|---|---|
| `/` | metti il focus sulla barra di ricerca |
| `↑` `↓` oppure `k` `j` | sposta la selezione nella lista |
| `Enter` | apri la pagina della carta selezionata |
| `Esc` | dalla pagina carta torna ai risultati; dalla barra toglie il focus |
| `v` | cambia vista (split → grid → text) |
| `←` `→` | pagina precedente / successiva |

### 8.6 Attribuzioni

Il footer di ogni pagina contiene:
- il credito a Scryfall per i dati e le immagini;
- l'avviso della Wizards of the Coast Fan Content Policy.

Le immagini delle carte non vengono mai ritagliate in modo da nascondere artista o copyright.

## 9. Deploy e operazioni

- **VPS** con circa 8 GB di RAM (Hetzner o equivalente), Docker Compose con quattro servizi:
  - `app`: SvelteKit con `adapter-node`;
  - `worker`: job di import con cron (supercronic) alle 04:00 UTC;
  - `postgres`: PostgreSQL 17, volume persistente;
  - `caddy`: reverse proxy con HTTPS automatico.
- **Cloudflare** (piano gratuito) davanti: cache degli asset statici e delle pagine set e sintassi, protezione dal traffico abusivo. Le ricerche non vengono messe in cache da Cloudflare.
- **Backup**: `pg_dump` notturno su object storage compatibile S3, conservato per 14 giorni.
- **CI** (GitHub Actions), a ogni push:
  - lint, typecheck, test unitari, compatibilità e benchmark;
  - Playwright sulle pull request.
- **Deploy**: dopo un merge su `main` la CI costruisce l'immagine, la pubblica su GitHub Container Registry, poi si collega via SSH al VPS ed esegue `docker compose pull && docker compose up -d`.

## 10. Test

- **Unitari (Vitest):** parser (ogni regola della grammatica e ogni errore, con posizione), ogni operatore, normalizzazione, maschere colori e nomi delle gilde, scelta della stampa preferita.
- **Compatibilità:** 100 query reali in `tests/compat/queries.txt`.
  - `pnpm compat:refresh` interroga l'API di Scryfall (una richiesta ogni 100 ms) e salva gli `oracle_id` attesi in `tests/compat/fixtures/`.
  - In CI il test confronta i nostri risultati con le fixture, senza chiamare Scryfall.
  - Soglia: almeno il 95% delle query deve dare insiemi identici; le differenze vengono riportate.
- **Benchmark:** 50 query rappresentative su un indice sintetico di 32.000 carte. L'indice si genera replicando, con nomi e valori variati, una fixture reale di 2.000 carte salvata nel repository. Così il benchmark ha la dimensione reale senza scaricare i file bulk in CI. Il test fallisce se il p95 supera i 20 ms.
- **E2E (Playwright):**
  - ricerca da home, navigazione da tastiera nella vista divisa, apertura della pagina carta;
  - ricerca per nome italiano;
  - errore di sintassi mostrato;
  - cambio lingua dell'interfaccia.
- **Import:** test d'integrazione su un mini bulk di 50 carte contro un Postgres in Docker. Verifica lo scambio atomico delle tabelle, l'annullamento al controllo di sanità e l'idempotenza degli snapshot prezzi.

## 11. Fuori dalla fase 1

- Ricerca in linguaggio naturale (fase 3).
- Prezzi da CardTrader e price guide Cardmarket (fase 2); grafici dei prezzi (fase 4).
- Account, collezione, mazzi (fase 4).
- Riconoscimento da foto (fase 5).
- Tema chiaro; viste raccoglitore e galleria.
- `unique:art`, confronti tra campi (`pow>tou`), operatori non elencati in 6.2.
- API pubblica documentata per terze parti: le API della sezione 7.2 servono al nostro frontend.

## 12. Vincoli e conformità

- Rispetto delle linee guida API di Scryfall: header richiesti, al massimo 10 richieste al secondo, nessun dato messo dietro paywall, attribuzione visibile.
- Fan Content Policy di Wizards of the Coast: il sito è gratuito e riporta l'avviso richiesto.
- Nessun dato personale raccolto nella fase 1, a parte i log tecnici di Caddy e Cloudflare.

## 13. Deviazioni accettate in implementazione

Differenze tra questa specifica e il codice della fase 1, decise durante l'implementazione e accettate in revisione. Dove contrastano con le sezioni sopra, vale questa.

- **Compatibilità (§10):** la suite compat gira **di notte** (`.github/workflows/nightly-compat.yml`), non a ogni push: import reale in un Postgres usa e getta, fixture riscaricate da Scryfall (`pnpm compat:refresh`), poi il confronto. Le fixture salvate nel repository servono solo come ultimo riferimento. `/cards/search` di Scryfall accetta 2 richieste al secondo: `compat:refresh` ne fa una ogni 550 ms, non ogni 100 ms.
- **Scambio delle tabelle (§4.2, punto 7):** non si rinominano le tabelle. In un'unica transazione ogni tabella vera viene svuotata (`DELETE`) e riempita dalla staging (`INSERT … SELECT`): le foreign key restano valide e chi legge non viene bloccato.
- **Bulk data (§4.1):** dal 2026 Scryfall pubblica i file bulk come JSON Lines compressi con gzip (`jsonl_download_uri`); il worker li decomprime e li legge in streaming riga per riga.
- **Prezzi (§6.2, `eur`/`usd`):** come su Scryfall, basta **una** stampa che soddisfa il confronto (non la più economica); senza prezzo normale vale quello foil (per `usd` poi l'etched).
- **Carte nascoste di default:** come su Scryfall, senza `include:extras` restano fuori token, emblemi e altri layout extra, le carte con content warning, quelle che esistono solo come playtest o in set memorabilia/token e quelle non legali in nessun formato, mai in busta e solo digitali o solo in set funny; `s:`, `a:`, `banned:` e `lang:` diverso dall'inglese le mostrano comunque.
- **`t:` con parole di tipo inglesi:** un termine fatto di parole di tipo inglesi (`t:creature`, `t:dragon`) cerca solo nella riga del tipo Oracle, non nelle righe stampate localizzate (come Scryfall: "Dragonete" non è `t:dragon`); le parole non inglesi cercano anche lì.
- **Pannello filtri visuali (§2, §7.1):** previsto da questa specifica ma assente dal piano, è stato aggiunto come Task 20b (`FilterPanel.svelte`): scrive e modifica termini nella query, che resta la fonte di verità.
- **Latenza (§6.6, §10):** il target **p95 < 20 ms** vale sull'hardware di produzione e si misura sul VPS con `deploy/measure-p95.ts` (docs/deploy.md, "Verifica prestazioni"). In CI il benchmark (indice sintetico di 32.000 carte con testi localizzati e più stampe per carta) e il controllo sull'indice reale nella suite compat usano soglie tolleranti (`GRIMORIO_P95_LIMIT_MS`: 60 ms e 80 ms), perché i runner condivisi sono più lenti e rumorosi.
