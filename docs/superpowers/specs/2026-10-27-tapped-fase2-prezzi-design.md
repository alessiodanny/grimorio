# Tapped — Fase 2: prezzi da Cardmarket e CardTrader

- **Data:** 2026-10-27
- **Stato:** in revisione
- **Base:** la fase 1 (`2026-10-26-grimorio-fase1-design.md`, "Grimorio" è il nome provvisorio poi diventato Tapped). Qui
  si descrive solo ciò che cambia o si aggiunge.

## 1. Obiettivo

Mostrare, per ogni stampa, quanto costa davvero comprarla oggi, con due fonti europee in più rispetto a Scryfall:

1. **Cardmarket**: la price guide ufficiale (prezzo minimo, trend, media a 30 giorni, normale e foil).
2. **CardTrader**: il prezzo più basso in vendita, **per lingua** e per foil, anche con CardTrader Zero.

Il punto di forza è il multilingua: sulla pagina della stampa italiana si vede quanto costa la copia italiana.

I prezzi si possono anche cercare (`ct<1`, `cm<0.5`, `order:ct`) e lo storico viene conservato per i grafici della fase 4.

## 2. Decisioni chiave

| Tema | Decisione |
|---|---|
| Fonte Cardmarket | Price guide pubblica giornaliera (`price_guide_1.json`); l'API di Cardmarket è chiusa a nuove app |
| Fonte CardTrader | API ufficiale v2 con token del proprietario del sito |
| Dettaglio CardTrader | Minimo in condizione NM o migliore, per lingua e foil, più il minimo acquistabile con CardTrader Zero |
| Ricerca | `eur:`/`usd:` restano come Scryfall; nuovi `ct:` e `cm:`, e `order:ct`/`order:cm` |
| Storico | Solo i cambiamenti; ogni giorno per 12 mesi, poi un valore a settimana |
| Link ai negozi | Diretti al prodotto, con parametro di affiliazione facoltativo da variabile d'ambiente |
| Valuta | Euro, in centesimi interi |

## 3. Fonti

### 3.1 Cardmarket

- File pubblici, senza login, aggiornati ogni giorno (Cardmarket li ha resi pubblici a luglio 2025: "Anyone can import
  and incorporate the data into their own applications"):
  - `https://downloads.s3.cardmarket.com/productCatalog/priceGuide/price_guide_1.json` (circa 26 MB);
  - `https://downloads.s3.cardmarket.com/productCatalog/productList/products_singles_1.json` (circa 21 MB), solo per
    diagnostica: non serve all'import.
- Forma: `{ version, createdAt, priceGuides: [{ idProduct, idCategory, avg, low, trend, avg1, avg7, avg30, "avg-foil",
  "low-foil", "trend-foil", "avg1-foil", "avg7-foil", "avg30-foil" }] }`. I valori possono essere `null`. La valuta non è
  indicata: è l'euro.
- `idProduct` è lo stesso numero di `cardmarket_id` di Scryfall. Un prodotto Cardmarket copre **tutte le lingue** di una
  stampa: le stampe Scryfall della stessa carta in lingue diverse condividono lo stesso `cardmarket_id`.
- Si tengono `low`, `trend`, `avg30` e le tre varianti foil. `avg`, `avg1` e `avg7` no: aggiungono poco a una pagina che
  già mostra trend e media a 30 giorni.
- Nota: il prezzo `eur` di Scryfall è già il `trend` di Cardmarket (verificato su `idProduct=1`). Le due fonti restano
  separate: Scryfall resta la base di `eur:`, compatibile con la sua sintassi.

### 3.2 CardTrader

- API v2, `https://api.cardtrader.com/api/v2`, header `Authorization: Bearer <CARDTRADER_TOKEN>`. Il token si genera
  dalla pagina impostazioni del profilo CardTrader. Il job non parte senza `CARDTRADER_TOKEN`.
- Limiti: 200 richieste ogni 10 secondi in totale, 10 al secondo su `/marketplace/products`. Il job ne fa al massimo 8 al
  secondo, con backoff sui `429`.
- Chiamate:
  1. `GET /info`: verifica il token e la **valuta dell'account**, che deve essere EUR (i prezzi arrivano "nella tua
     valuta"). Se non lo è, il job fallisce con un messaggio chiaro.
  2. `GET /games` → id di Magic; `GET /expansions` → espansioni, filtrate per gioco.
  3. Per ogni espansione `GET /blueprints/export?expansion_id=`: ogni blueprint ha `scryfall_id`, `card_market_ids` e
     `tcg_player_id`.
  4. Per ogni espansione, per ogni **lingua** in cui il set Scryfall corrispondente è stampato e per foil sì/no (foil
     solo se il set ha stampe foil): `GET /marketplace/products?expansion_id=&language=&foil=`.
- Ogni risposta di `/marketplace/products` dà, per blueprint, **i 25 prodotti più economici**, non tutti. Per ogni
  `(blueprint, lingua, foil)` si calcolano:
  - `min`: il prezzo più basso tra i prodotti in condizione NM o migliore, non firmati, non alterati e non graduati;
  - `min_zero`: lo stesso, solo tra quelli acquistabili con CardTrader Zero (`user.can_sell_via_hub`);
  - `count`: quanti dei 25 rispettano i filtri.

  Se nessuno dei 25 è in condizione NM o migliore, `min` resta vuoto: meglio nessun prezzo che il prezzo di una copia
  rovinata.
- Stima: circa 1.000 espansioni, circa 2.800 coppie set/lingua, quindi circa 7.000 richieste, che a 8 al secondo fanno
  circa 15 minuti a notte. Da misurare al primo giro.

### 3.3 Collegamento con le stampe

- **Cardmarket:** `printings.cardmarket_id = idProduct`. Se più prodotti puntano alla stessa stampa (succede: Scryfall e
  Cardmarket "non si allineano al 100%"), vale quello con l'id più basso, e il caso finisce nei conteggi del job.
- **CardTrader:** il `scryfall_id` del blueprint indica una stampa (di solito quella inglese). Da quella si prendono set e
  numero di collezione; il prezzo per la lingua `xx` va alla stampa con stesso set, stesso numero e lingua `xx`. I
  blueprint senza `scryfall_id`, o con uno sconosciuto, si contano e si scartano.
- I codici lingua di CardTrader (`mtg_language`) e quelli di Scryfall (`lang`) vanno confrontati al primo giro: la tabella
  di conversione sta nel codice, con un test.

## 4. Job dei prezzi

- Nuovo job `worker/prices.ts` alle **05:00 UTC**, dopo l'import Scryfall delle 04:00, così le stampe sono già
  aggiornate. Riga nel `deploy/crontab`, script `pnpm run prices` come per l'import.
- Le due fonti sono **indipendenti**: se una fallisce, l'altra viene comunque salvata. Ogni fonte ha la sua riga in
  `import_runs`, che riceve la colonna `kind` (`scryfall` \| `cardmarket` \| `cardtrader`). Le righe esistenti diventano
  `scryfall`.
- Flusso per fonte:
  1. scarica (Cardmarket: un file; CardTrader: le chiamate di §3.2) e calcola i prezzi del giorno;
  2. **controllo di sanità**: se le righe con prezzo sono meno del 70% di quelle del giorno prima, la fonte fallisce e i
     prezzi del giorno prima restano;
  3. in una transazione: sostituisce la tabella `*_current` della fonte e aggiunge allo storico solo i valori cambiati
     (§5);
  4. chiude la sua riga di `import_runs` con i conteggi (righe, stampe collegate, blueprint scartati, prodotti doppi).
- Alla fine, se almeno una fonte è andata bene, `NOTIFY cards_updated`: l'app ricarica l'indice come dopo l'import.
- `PRICES_HEALTHCHECK_URL` (facoltativa): ping se entrambe le fonti sono andate bene, `<URL>/fail` altrimenti.
- Lo stesso job applica la conservazione dello storico (§5.3) una volta al giorno.

## 5. Modello del database

Tutti i prezzi sono in **centesimi di euro** (`integer`), non `numeric`: occupano meno spazio e non hanno arrotondamenti.

### 5.1 Prezzi correnti

Piccole, riscritte ogni giorno; l'indice legge solo queste.

`cardmarket_prices_current`

| Colonna | Tipo |
|---|---|
| `id_product` | integer, PK |
| `low`, `trend`, `avg30`, `low_foil`, `trend_foil`, `avg30_foil` | integer, nullable |
| `date` | date |

`cardtrader_prices_current`

| Colonna | Tipo |
|---|---|
| `printing_id` | uuid (stampa Scryfall, già nella lingua giusta) |
| `foil` | boolean |
| `min`, `min_zero` | integer, nullable |
| `count` | smallint |
| `blueprint_id` | integer |
| `date` | date |

- PK `(printing_id, foil)`.

`cardtrader_blueprints`: `id` PK, `expansion_id`, `scryfall_id`, `name`, `version`, `card_market_ids` (integer[]),
riscritta a ogni giro. Serve per i link (§7.3) e per la diagnostica.

### 5.2 Storico

`cardmarket_price_history` e `cardtrader_price_history` hanno le stesse colonne delle tabelle correnti, con PK che include
`date`. Sono partizionate per mese come `price_snapshots`.

- Si scrive una riga **solo se almeno un valore è cambiato** rispetto all'ultima riga della stessa chiave. Il prezzo a
  una data è l'ultima riga con data minore o uguale.
- Quando un prezzo sparisce (carta esaurita) si scrive una riga con i valori vuoti, così lo storico non continua a
  mostrare un prezzo vecchio.

### 5.3 Conservazione

- Per i primi 12 mesi si tiene ogni cambiamento.
- Oltre i 12 mesi resta, per ogni chiave e settimana ISO, solo l'ultima riga della settimana.
- Vale anche per `price_snapshots` di Scryfall, che non è a cambiamenti ma completo: lì oltre i 12 mesi restano le righe
  del lunedì.
- Stima di spazio, da verificare nella prima settimana: oggi `price_snapshots` occupa circa 15 MB al giorno (114.000
  righe). Le tabelle a cambiamenti dovrebbero restare sotto i 10 MB al giorno in totale. L'obiettivo è stare sotto i
  10 GB per tutte le fonti nel primo anno; se la misura dice altro, si rivede prima del lancio.

## 6. Ricerca

### 6.1 Indice

Ogni `IndexedPrinting` riceve:

- `cm`: il prezzo minimo Cardmarket della stampa (`low`, altrimenti `low_foil`), in euro. È uguale per tutte le lingue
  della stampa, perché Cardmarket non distingue le lingue nella price guide;
- `ct`: il prezzo minimo CardTrader **per la lingua di quella stampa** (`min`, altrimenti il `min` foil), in euro.

Il caricamento dell'indice legge le due tabelle `*_current` con un join su `cardmarket_id` e su `printing_id`.

### 6.2 Operatori

| Chiave | Significato | Note |
|---|---|---|
| `cm` | prezzo minimo Cardmarket | numerico, operatori `= != < <= > >=`, come `eur` |
| `ct` | prezzo minimo CardTrader, NM o migliore, nella lingua della stampa | come sopra |

- Come `eur`, basta **una** stampa che soddisfa il confronto. `lang:it ct<1` trova le carte con una copia italiana a
  meno di un euro.
- `order:cm` e `order:ct` ordinano per il valore più basso tra le stampe visibili; le carte senza prezzo vanno in fondo.
- Scryfall non ha questi operatori: la suite di compatibilità non cambia. La guida alla sintassi e il pannello filtri
  (ordinamento) li includono.

## 7. Pagine e API

### 7.1 Pagina carta

Nuova sezione **Prezzi** per la stampa mostrata:

| Fonte | Normale | Foil |
|---|---|---|
| Cardmarket | minimo · trend · media 30 giorni | idem |
| CardTrader (lingua della stampa) | minimo NM · minimo con Zero | idem |
| CardTrader (tutte le lingue) | minimo NM | idem |
| Scryfall (USD, TCGplayer) | come oggi | come oggi |

- Sotto la tabella: data di aggiornamento di ogni fonte e il pulsante "Compra" per ciascun negozio (§7.3).
- La tabella delle stampe aggiunge le colonne `CM` e `CT`, con il minimo di ciascuna fonte.
- Una fonte senza prezzi per la stampa mostra "Nessuna offerta", non uno zero.

### 7.2 Anteprima e risultati

- L'anteprima della vista divisa mostra una riga compatta: "Cardmarket da X € · CardTrader da Y €" (CardTrader nella
  lingua della stampa mostrata).
- Le viste griglia e testo non cambiano.

### 7.3 Link ai negozi

- **Cardmarket:** `https://www.cardmarket.com/<locale>/Magic/Products?idProduct=<id>` (la stessa forma che usa Scryfall,
  senza i suoi parametri `referrer` e `utm_*`).
- **CardTrader:** pagina del blueprint. Il formato dell'URL va verificato sul sito; finché non è confermato resta la
  ricerca per nome di oggi.
- **Affiliazione:** `CARDMARKET_AFFILIATE_PARAMS` e `CARDTRADER_AFFILIATE_PARAMS` (facoltative, per esempio
  `referrer=tapped`) vengono aggiunte ai link così come sono. Senza, i link sono semplici. I link hanno
  `rel="sponsored noopener"` quando l'affiliazione è attiva.

### 7.4 API JSON

- `GET /api/cards/[id]`: ogni stampa riceve `prices: { cardmarket: {...} | null, cardtrader: {...} | null }` con le date.
- `GET /api/search`: ogni risultato riceve `cm` e `ct` della stampa mostrata.

## 8. Attribuzione e conformità

- Nella sezione prezzi e nel footer: "Prezzi da Cardmarket e CardTrader", con link.
- **Da fare prima del lancio (proprietario del sito):**
  - creare il token CardTrader e impostare l'account in euro;
  - chiedere per scritto a CardTrader se mostrare e conservare i prezzi su un sito pubblico è consentito, e a quali
    condizioni: la documentazione dell'API non ne parla;
  - leggere le condizioni d'uso delle pagine Cardmarket "Price Guide" e "Product List" (dietro una verifica di Cloudflare,
    non lette in questa specifica);
  - iscriversi ai programmi di affiliazione, se si vuole usarli.
- La pagina privacy non cambia: nessun dato personale in più.

## 9. Test

- **Unitari:**
  - lettura della price guide (valori nulli, prodotti doppi, conversione in centesimi);
  - calcolo di `min`, `min_zero` e `count` dai 25 prodotti (condizioni, firmati, alterati, graduati, Zero);
  - conversione dei codici lingua;
  - operatori `cm` e `ct`, ordinamenti, carte senza prezzo;
  - costruzione dei link con e senza affiliazione.
- **Integrazione (Postgres in Docker):**
  - job con fonti finte: tabelle correnti, storico solo con i cambiamenti, riga vuota quando un prezzo sparisce;
  - fonte che fallisce senza toccare l'altra; controllo di sanità; valuta diversa da EUR;
  - conservazione oltre i 12 mesi;
  - indice con i nuovi campi.
- **E2E:** la pagina carta mostra la sezione prezzi; `ct<` dalla barra di ricerca.
- **Fixture:** un estratto della price guide e alcune risposte di CardTrader salvate nel repository, così i test non
  usano la rete.

## 10. Deploy

- Nuove variabili nel `.env` del VPS: `CARDTRADER_TOKEN` (obbligatoria per il job), `PRICES_HEALTHCHECK_URL`,
  `CARDMARKET_AFFILIATE_PARAMS`, `CARDTRADER_AFFILIATE_PARAMS` (facoltative).
- Nuova riga nel crontab del `worker` alle 05:00 UTC; nuovo check su healthchecks.io in `docs/deploy.md`.
- Migrazioni: nuove tabelle, partizioni dello storico, colonna `kind` in `import_runs`.

## 11. Fuori dalla fase 2

- Grafici dei prezzi e avvisi di prezzo (fase 4).
- Prezzi Cardmarket per lingua o condizione: la price guide non li ha.
- Altri negozi (TCGplayer oltre a quanto già dà Scryfall, Card Kingdom, MTGO).
- Prezzi delle carte sigillate (buste, box).

## 12. Rischi aperti

- CardTrader potrebbe non consentire l'uso pubblico dei prezzi, o limitare il token: senza una risposta scritta la fonte
  resta disattivabile togliendo `CARDTRADER_TOKEN`, e il resto del sito funziona.
- I 25 prodotti per blueprint possono non contenere copie NM nelle lingue più comuni: `min` vuoto anche se in vendita ce
  ne sono. Si misura al primo giro quante coppie restano vuote.
- La copertura di `cardmarket_id` in Scryfall non è completa: le stampe senza id non hanno prezzi Cardmarket.
- Lo spazio dello storico (§5.3) è una stima.

## 13. Deviazioni accettate in implementazione

Differenze tra questa specifica e il codice, emerse in implementazione e sui dati reali (piano, Task 1–13). Dove
contrastano con le sezioni sopra, vale questa.

- **Offerte CardTrader (§3.2):** `/marketplace/products` non restituisce 25 offerte per blueprint, come dice la
  documentazione, ma tutte, già ordinate dalla più economica (fino a 124 nelle risposte del 2026-10-27). Il minimo NM è
  quindi affidabile; il rischio "nessuna copia NM tra le prime 25" di §12 non si presenta. In compenso le risposte sono
  grandi: vedi la voce sul volume.
- **Codici e condizioni CardTrader (§3.3):** verificati sulle risposte reali. Lingue `en`, `fr`, `de`, `it`, `jp`,
  `kr`, `pt`, `ru`, `es`, `zh-CN`, `zh-TW` (altri codici: risposta 400); condizioni `Mint`, `Near Mint`,
  `Slightly Played`, `Moderately Played`, `Played`, `Poor`. Un estratto reale anonimizzato è in
  `tests/fixtures/prices/cardtrader/`, con un test di contratto.
- **Valuta CardTrader (§3.2):** `/info` non riporta la valuta dell'account (e contiene uno `shared_secret`, che non va
  mai salvato né registrato). La valuta si controlla su ogni offerta (`price.currency`).
- **`cardmarket_id` solo sulle stampe inglesi (§3.1, §3.3):** Scryfall lo mette quasi solo sulla stampa inglese
  (98.505 su 116.694 inglesi, 852 su 53.385 italiane). Le altre lingue prendono il prodotto dalla stampa con lo stesso
  set e numero, nell'indice e nella pagina carta; senza questo le pagine non inglesi non avrebbero prezzi Cardmarket.
- **`scryfall_id` dei blueprint con suffisso (§3.3):** alcune varianti hanno un id come `…-b714-e`; si tiene l'UUID
  iniziale, gli altri valori non validi diventano assenti.
- **Stesse stampe da più blueprint (§3.3):** CardTrader elenca alcune carte in più espansioni, quindi più blueprint
  possono cadere sulla stessa stampa e finitura. I loro minimi si uniscono (prezzo più basso, blueprint più economico) e
  si contano in `merged`.
- **Richieste in parallelo (§3.2):** CardTrader impiega in media 5,4 s per risposta; una espansione alla volta il giro
  durerebbe circa 8 ore. Il job legge 6 espansioni insieme, sempre con al massimo 8 partenze al secondo.
- **Volume CardTrader (§3.2, misurato il 2026-10-28):** 797 espansioni, 7.791 richieste (non 7.000), circa **10 GB**
  scaricati a giro. Durata: 95 minuti a cache fredda, 17 minuti quando CardTrader ha le risposte in cache (giri
  ravvicinati). Picco di memoria del job circa 700 MB.
- **Link CardTrader (§7.3):** diretto al blueprint, `https://www.cardtrader.com/cards/<id>` (porta alla pagina
  localizzata); la ricerca per nome resta solo quando non c'è un blueprint.
- **`order:cm`/`order:ct` (§6.2):** ordinano per il prezzo della stampa mostrata, come `order:eur`, non per il minimo
  tra tutte le stampe.
- **API (§7.4):** in `/api/cards/[id]` ogni stampa ha i minimi `cm` e `ct`, non l'oggetto `prices` completo (sarebbe una
  query per stampa).
- **Connessioni al database:** `max_lifetime` di postgres.js è disattivato. Di default chiude le connessioni dopo 30–60
  minuti, anche quella riservata al lock del job: al primo giro reale (95 minuti) lo sblocco del lock ha mandato in crash
  il processo.
- **Minimi fuori scala (§6.1, §7.1, misurato il 2026-10-28):** il minimo di Cardmarket è il singolo annuncio più
  economico, e a volte è assurdo: Ajani Goldmane SLD 745 aveva `low` = `low_foil` = 5.000 € con `trend` 0 e
  `trend_foil` 212 €, e un deck che la conteneva sembrava valere 10.000 €. Sui 126.318 prodotti della price guide, il
  rapporto fra minimo e riferimento (il trend, 0 = nessuna vendita, altrimenti la media a 30 giorni) è:

  | rapporto          | `low`   | `low_foil` |
  | ----------------- | ------- | ---------- |
  | ≤ 1×              | 106.257 | 67.013     |
  | 1–2×              | 3.783   | 3.015      |
  | 2–3×              | 371     | 328        |
  | 3–5×              | 246     | 276        |
  | 5–10×             | 155     | 202        |
  | 10–20×            | 81      | 91         |
  | 20–50×            | 85      | 74         |
  | > 50×             | 91      | 121        |
  | senza riferimento | 13.747  | 1.784      |

  Non c'è uno stacco netto, ma sotto 5× ci sono soprattutto carte poco scambiate (Summer Magic, 30th Anniversary) con
  un minimo plausibile; sopra 5× annunci da migliaia di euro per carte da decine (Mana Vault SLD 796★ a 100.000 € con
  trend 700 €, Springleaf Drum BRR 118z a 10.000 € con trend 1,26 €). I `low` senza riferimento sono quasi tutti
  prodotti solo foil, dove `low` = `low_foil`; i `low_foil` senza riferimento sono quasi tutti stampe solo normali con
  annunci foil fantasma (Gruul Signet C16 a 1.000 € con trend normale 0,41 €).
  **Regola** (`lowReferences`, `isOutlierLow`, `credibleLow` in `src/lib/server/prices/cardmarket.ts`): un minimo più
  di **5 volte** il riferimento della sua finitura (senza vendite di quella finitura, quello dell'altra) è fuori scala.
  Nell'indice (`cm`, `cmFoil`, quindi ricerca, deck e collezione) vale il riferimento; nella pagina carta il minimo non
  si mostra, perché trend e media sono accanto. Senza nessun riferimento il minimo resta com'è (Volcanic Island di
  Summer Magic a 15.000 € è plausibile). Sulle stampe con prezzi, la regola tocca 339 minimi normali su 99.497 e 534
  foil su 63.630; ne restano senza giudizio 348 e 202.
  **Anche in basso (2026-10-29).** Il minimo è l'annuncio più economico in qualunque lingua e condizione, e Cardmarket
  non scende sotto 0,02 €: con il prezzo più basso tra le stampe, i deck in produzione mostravano quasi ogni carta a
  0,02–0,03 € (Counterspell 5ED: minimo 0,03 €, trend 1,43 €). Sul listino del 2026-10-29, rapporto riferimento/minimo
  per i minimi sotto il riferimento:

  | Riferimento / minimo | `low`  | `low_foil` |
  | -------------------- | ------ | ---------- |
  | 1–2×                 | 30.359 | 22.619     |
  | 2–3×                 | 18.238 | 11.763     |
  | 3–5×                 | 23.524 | 12.126     |
  | 5–10×                | 28.439 | 12.691     |
  | 10–20×               | 11.560 | 5.489      |
  | 20–50×               | 2.192  | 962        |
  | > 50×                | 217    | 90         |

  Nemmeno qui c'è uno stacco: la regola diventa simmetrica con lo stesso rapporto, e un minimo sotto un **quinto** del
  riferimento è fuori scala come uno oltre il quintuplo. Tocca 39.480 minimi normali su 123.831 giudicati e 18.412 foil
  su 72.470 (su tutti i prodotti del listino). Le carte da pochi centesimi restano com'erano: un minimo di 0,02 € con un
  trend di 0,06 € è un prezzo vero.
