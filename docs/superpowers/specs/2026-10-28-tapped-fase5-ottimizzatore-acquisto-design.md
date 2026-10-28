# Tapped — Fase 5: ottimizzatore d'acquisto

- **Data:** 2026-10-28
- **Stato:** decisa in autonomia. Il proprietario ha consegnato la roadmap (`TAPPED ROADMAP.md`, fase 1, feature 1) e ha
  chiesto di progettare senza fargli domande; le scelte che toccano a lui sono in §13.
- **Base:** fasi 1–4. Qui si descrive solo ciò che si aggiunge.

## 1. Obiettivo

Data una lista di carte da comprare (le mancanti di un deck, o una lista incollata), Tapped propone **il carrello più
economico su CardTrader, spedizioni incluse**: quali venditori, quali copie, quanto costa ogni pacco, il totale. Accanto
mostra quanto si spenderebbe comprando ogni carta al prezzo più basso (un pacco per venditore) e prendendo tutto da un
solo venditore, così il risparmio è evidente.

È il primo pezzo del ciclo «costruisco, compro meglio, vengo avvisato»: il deck dice cosa manca, l'ottimizzatore dice
dove comprarlo.

## 2. Decisioni chiave

| Tema | Decisione |
|---|---|
| Fonte delle offerte | **CardTrader**: l'API dà le offerte dei singoli venditori e i loro metodi di spedizione con i costi |
| Cardmarket | Nessun dato per venditore (abbiamo solo la price guide): compare come **riferimento** «solo carte, spedizioni escluse» |
| Aggiornamento | Offerte salvate ogni notte dal job dei prezzi; l'ottimizzazione gira su quei dati, mai sull'API in diretta |
| Venditori | Solo **UE-27** (niente dogana verso l'Italia); il filtro paese restringe ancora |
| Destinazione | **Italia**: l'API restituisce i costi verso il paese dell'account CardTrader del token (italiano). Detto in pagina |
| Spedizione | Metodo più economico ammesso per peso stimato e subtotale; soglie di spedizione gratuita applicate |
| CardTrader Zero | Mostrato a parte (solo carte): la tariffa dell'hub non è nell'API, la calcola CardTrader al checkout |
| Algoritmo | Greedy da due partenze + ricerca locale (chiudi/apri venditore, sposta copia), con tempo massimo (§6) |
| Ingressi | Pagina **/buy** con lista incollata (anche senza account) e pulsante «Compra le carte che mancano» sul deck |
| Filtri | Lingue, condizione minima, foil, paesi dei venditori, solo spedizioni tracciate, budget massimo |
| Privacy | Nessuna lista salvata; il deck privato si apre solo per il proprietario |

## 3. I dati di CardTrader (verificati il 2026-10-28)

- `GET /marketplace/products?expansion_id=…&language=…&foil=…` (già usato dal job) restituisce, per blueprint, le offerte
  ordinate per prezzo: in media ~100 per blueprint, fino a 265 (DMU, inglese). Ogni offerta ha `price_cents`,
  `quantity`, `properties_hash.condition` (`Mint`, `Near Mint`, `Slightly Played`, `Moderately Played`, `Played`,
  `Poor`; a volte vuota) e `user` con `id`, `username`, `country_code`, `user_type` (`pro`/`normal`),
  `can_sell_via_hub` (Zero).
- Il 38% delle offerte inglesi viene da USA e Canada, il resto quasi tutto da paesi UE.
- `GET /shipping_methods?username=…` restituisce i metodi del venditore: `name`, `tracked`, `parcel`, giorni stimati,
  `free_shipping_threshold_quantity`, `free_shipping_threshold_price`, `max_cart_subtotal_price` e
  `shipping_method_costs` (fasce `from_grams`–`to_grams` con il prezzo). Le fasce non sono ordinate.
- La tariffa di CardTrader Zero (hub → acquirente) non è esposta.

## 4. Dati salvati

### 4.1 `cardtrader_offers`

Riscritta ogni notte, senza storico e **esclusa dai backup** (si rigenera con il job dei prezzi).

| Colonna | Tipo | Note |
|---|---|---|
| `printing_id` | uuid | stampa Scryfall, nella lingua dell'offerta (stessa mappatura dei minimi, fase 2 §3.3) |
| `foil` | boolean | |
| `seller_id` | integer | → `cardtrader_sellers.id` (senza foreign key: le tabelle si riscrivono) |
| `condition` | smallint | 0 Mint, 1 Near Mint, 2 Slightly Played, 3 Moderately Played, 4 Played, 5 Poor |
| `price` | integer | centesimi di euro |
| `quantity` | smallint | copie disponibili (al massimo 32.767) |
| `blueprint_id` | integer | per il link alla pagina CardTrader |

Indice su `(printing_id, foil)`.

Si salvano solo le offerte **ammesse**: euro, quantità > 0, non firmate, alterate, gradate né in vacanza, condizione nota,
venditore in un paese UE-27. Per ogni stampa e finitura si tengono le più economiche per fascia di condizione: **8** Mint
o Near Mint, **4** Slightly Played, **2** peggiori. Le offerte inglesi da sole arrivano a milioni: con questo taglio si
stimano 4–5 milioni di righe (~500 MB con l'indice), abbastanza per consolidare i pacchi senza tenere tutto.

### 4.2 `cardtrader_sellers`

| Colonna | Tipo | Note |
|---|---|---|
| `id` | integer PK | id CardTrader |
| `username` | text | pubblico su CardTrader |
| `country` | text | ISO 3166-1 alpha-2 |
| `pro` | boolean | `user_type = 'pro'` |
| `zero` | boolean | `can_sell_via_hub` |
| `shipping` | jsonb | metodi normalizzati (§5), `null` finché non letti |
| `shipping_checked_at` | timestamptz | |
| `seen_on` | date | ultima notte in cui aveva offerte |

I venditori si aggiornano (upsert) a ogni giro; quelli non visti da 30 giorni si cancellano. I metodi di spedizione si
rileggono **a rotazione**: ogni notte quelli mai letti o più vecchi di 7 giorni, al massimo 3.000 richieste (~6 minuti
a 8 al secondo). Il primo giro può richiedere più notti: un venditore senza metodi non entra nell'ottimizzazione e la
pagina dice quante offerte sono state escluse per questo.

## 5. Modello delle spedizioni

- **Peso stimato** di un pacco di *n* carte: `12 + 2·n` grammi (una carta: 14 g, la fascia più bassa vista nei dati).
  È una stima: la pagina lo dice.
- Un metodo è **ammesso** per un pacco se il peso cade in una delle sue fasce e il subtotale non supera
  `max_cart_subtotal_price`. Con «solo tracciate» si tengono solo i metodi `tracked`.
- **Costo** del metodo: il prezzo della fascia; zero se il pacco raggiunge `free_shipping_threshold_quantity` copie o
  `free_shipping_threshold_price` di subtotale.
- Il costo di un venditore è quello del metodo ammesso più economico. Senza metodi ammessi il venditore non può
  ricevere quel pacco (peso o valore fuori dai limiti).

## 6. L'ottimizzazione

### 6.1 Il problema

Copie richieste *U* (per carta, una o più); per ogni carta le offerte ammesse dai filtri (tutte le stampe della carta,
nelle lingue scelte). Si sceglie un'offerta per ogni copia, rispettando le quantità disponibili, minimizzando

    Σ prezzi delle copie + Σ costo di spedizione di ogni venditore usato (§5)

È un problema di localizzazione di impianti con costi a gradini, NP-difficile: serve una soluzione buona e veloce.

### 6.2 Algoritmo

1. **Partenza A, carta per carta:** ogni copia all'offerta più economica (è anche il confronto «prezzo più basso carta
   per carta» della pagina, con le sue spedizioni).
2. **Partenza B, copertura golosa:** si aprono uno alla volta i venditori che costano meno per copia coperta
   (prezzi più spedizione, diviso le copie che coprono ancora), finché tutte le copie sono coperte o non ci sono più
   venditori utili.
3. **Ricerca locale** su ciascuna partenza, finché una mossa migliora il totale:
   - *chiudi un venditore:* le sue copie vanno sui venditori già aperti (o sull'offerta più economica se nessuno le ha);
   - *apri un venditore:* prende tutte le copie che da lui costano meno, contando come cambiano le spedizioni;
   - *sposta una copia* su un altro venditore aperto.
   Si applica la mossa che migliora di più; a parità decide l'id del venditore, così il risultato è ripetibile.
4. Vince il totale più basso. Tempo massimo 2 s (poi si restituisce il migliore trovato, e la pagina non lo dice perché
   è comunque valido).

Per contenere i calcoli, per ogni carta si tengono le 40 offerte più economiche più quelle dei venditori che hanno
almeno due delle carte richieste.

### 6.3 Confronti

- **Carta per carta:** la partenza A, con un pacco per ogni venditore toccato.
- **Venditore unico:** il venditore che, da solo, copre più copie al costo più basso; se nessuno le ha tutte, si dice
  quante ne mancano e il confronto vale per quelle che ha.
- **CardTrader Zero:** ogni copia all'offerta Zero più economica; solo il costo delle carte, con la nota che la
  spedizione dall'hub la calcola CardTrader.
- **Cardmarket (riferimento):** somma dei prezzi minimi della price guide nella finitura scelta; solo carte.

### 6.4 Qualità

I test confrontano l'algoritmo con la soluzione esatta (enumerazione) su istanze casuali piccole a seme fisso: deve
trovarla o restarci entro il 3%, e non essere mai peggiore della partenza A.

## 7. Ingressi e filtri

### 7.1 Pagine

- **`/buy`** (`/it/buy`, `/en/buy`): un'area di testo per la lista (stessi formati dell'import dei deck: Arena, MTGO,
  lista semplice), i filtri e «Trova il carrello migliore». Funziona senza account.
- **Dal deck:** «Compra le carte che mancano» apre `/buy?deck=<id>`. Per il proprietario con una collezione la lista
  è quella delle mancanti (fase 4 §7.4); altrimenti tutte le carte di main, comandante e sideboard tranne le terre base.
  Il deck privato di un altro è come se non ci fosse (la pagina resta vuota).

### 7.2 Filtri (con i valori di partenza)

| Filtro | Valori | Partenza |
|---|---|---|
| Lingue | le 11 lingue con prezzi CardTrader | inglese + lingua della pagina |
| Condizione minima | Near Mint, Slightly Played, Moderately Played, Played, Poor | Near Mint |
| Foil | solo non foil, indifferente, solo foil | solo non foil |
| Paesi | tutti UE / un elenco | tutti UE |
| Solo spedizioni tracciate | sì/no | no |
| Budget massimo | euro, facoltativo | nessuno |

Con un budget superato la pagina lo dice («supera il budget di X €») e mostra comunque il carrello: decidere cosa
togliere spetta a chi compra.

### 7.3 Limiti

- Al massimo **150 carte diverse e 250 copie** per lista (un Commander intero ci sta).
- **20 ottimizzazioni per IP ogni 10 minuti** (limitatore già usato per l'import dei deck).

## 8. Risultato

Mobile-first, dall'alto:

1. **Riepilogo:** totale del carrello migliore (carte + spedizioni), numero di pacchi, risparmio rispetto a «carta per
   carta»; poi le righe dei confronti (§6.3).
2. **Pacchi**, uno per venditore: nome, paese, Pro/Zero, metodo di spedizione (nome, tracciata, giorni stimati) e
   costo («gratis» quando c'è la soglia), le copie (quantità, nome, set e numero, lingua, condizione, foil, prezzo) con
   il link alla pagina CardTrader della carta (parametri di affiliazione se configurati, `rel="sponsored"`).
3. **Non trovate:** le carte senza offerte con questi filtri.
4. **Note:** prezzi e disponibilità di stanotte (data), spedizioni verso l'Italia con peso stimato, venditori senza
   metodi di spedizione ancora letti.

## 9. Moduli

- `src/lib/buy/` (puro, testato): `types.ts`, `shipping.ts` (§5), `optimize.ts` (§6), `compare.ts` (§6.3).
- `src/lib/server/buy/`: `candidates.ts` (dalle carte richieste alle offerte, con i filtri, via indice e Postgres),
  `run.ts` (limiti, rate limit, risultato per la pagina).
- `src/lib/server/prices/`: le offerte e i venditori nel job (`cardtrader-offers.ts`), i metodi di spedizione nel client.
- Riuso: `parseDeckFile` e `resolveNames` (lista → carte), `missingCards` e `getDeckForViewer` (deck → lista),
  `createRateLimiter`, `shopLinks` e `affiliateParams`, le stampe e i prezzi dell'indice in memoria.

## 10. Il job dei prezzi

- Durante la lettura delle espansioni le offerte ammesse vanno, già tagliate per stampa (§4.1), in una tabella
  `UNLOGGED` di appoggio, una espansione alla volta: in memoria restano solo i venditori.
- Alla fine, in una transazione: controllo di sanità (almeno il 70% delle righe di ieri, come per i prezzi), scambio con
  `cardtrader_offers`, upsert dei venditori.
- Poi i metodi di spedizione a rotazione (§4.2). Un errore qui non fa fallire il job: si riprova la notte dopo.
- Nuovi conteggi in `import_runs.counts`: `offers`, `sellers`, `shipping_read`, `shipping_failed`.
- `deploy/backup.sh`: `pg_dump --exclude-table-data=cardtrader_offers`.

## 11. Privacy e vincoli

- Nessuna lista viene salvata né registrata; l'unico log è il conteggio del rate limit.
- Gli username dei venditori sono pubblici su CardTrader e li mostriamo solo nel risultato.
- Scryfall: nessun cambiamento; immagini e dati restano liberi.

## 12. Fuori ambito

- Wishlist salvata (arriverà con gli alert, feature 2).
- Destinazioni diverse dall'Italia (servirebbe un token CardTrader per paese).
- Mettere le carte nel carrello di CardTrader per conto dell'utente.
- Cardmarket per venditore (API chiusa ai nuovi sviluppatori).

## 13. Da confermare con il proprietario

- **Permesso di CardTrader** a mostrare offerte e venditori (era già tra le cose da chiedere per i prezzi).
- **Destinazione Italia:** va bene per un pubblico italiano; per altri paesi i costi sono indicativi.
- **Stima del peso** (§5): da tarare confrontando qualche carrello vero su CardTrader.

## 14. Deviazioni dall'implementazione

- **Algoritmo (§6.2):** oltre a chiudi/apri si spostano anche copie verso un venditore già nel carrello, una alla
  volta o tutte quelle di una carta (servono a raggiungere le soglie di spedizione gratuita), e alla fine si chiude
  per forza ogni venditore del carrello migliore ripartendo con la ricerca locale. Sulle istanze di prova trova sempre
  l'ottimo esatto.
- **Moduli (§9):** niente `compare.ts`; i confronti stanno in `optimize.ts` e in `run.ts`.
- **Tabella delle offerte (§10):** resta `UNLOGGED` anche dopo lo scambio (riscriverla come tabella normale vorrebbe
  dire copiare milioni di righe ogni notte): dopo un crash del database è vuota fino al giro successivo.
- **Zero (§4.2):** è una proprietà del venditore; basta un'offerta tramite l'hub per segnarlo.
- **Paesi (§7.2):** un solo paese oppure tutta l'UE, non un elenco a scelta multipla (più semplice da telefono).
- **Righe del risultato (§8):** il prezzo a destra è il totale della riga; con più copie sotto c'è il prezzo dell'una.
- **Pulsante sul deck (§7.1):** non compare al proprietario a cui non manca nessuna carta.
