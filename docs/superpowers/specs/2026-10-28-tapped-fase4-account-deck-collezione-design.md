# Tapped — Fase 4: account, deck e collezione

- **Data:** 2026-10-28
- **Stato:** approvata
- **Base:** fasi 1–3 (`2026-10-26-grimorio-fase1-design.md`, `2026-10-27-tapped-fase2-prezzi-design.md`,
  `2026-10-28-tapped-fase3-linguaggio-naturale-design.md`) e le decisioni raccolte in `../decisioni-fase4.md`. Qui si
  descrive solo ciò che si aggiunge.

## 1. Obiettivo

Finora Tapped serve a cercare carte. Con la fase 4 diventa un posto dove tenere le proprie: si entra con Google o
Discord, si costruiscono deck partendo dalla ricerca, se ne vedono statistiche, legalità e prezzo, e li si condivide con
un link. Nella seconda tappa si aggiunge la collezione, importata dalle app più usate, e ogni deck mostra quali carte
mancano e quanto costano.

La ricerca resta il centro: si aggiungono carte a un deck dagli stessi risultati e con la stessa sintassi (o con il
linguaggio naturale). Senza account il sito funziona esattamente come oggi.

## 2. Decisioni chiave

| Tema | Decisione |
|---|---|
| Accesso | OAuth con **Google** e **Discord**; niente password, niente email da inviare né da salvare |
| Sessioni | Nostre, in Postgres; cookie `HttpOnly` con un token di cui il database conserva solo l'hash |
| Deck | Main, sideboard, maybeboard, comandante; stampa preferita per riga; privati o pubblici |
| Import/export deck | Testo: Arena, MTGO, lista semplice |
| Statistiche | Curva, colori, tipi, legalità nel formato scelto, prezzo totale (Cardmarket e CardTrader) |
| Pagina pubblica | Indicizzabile, nella sitemap, con anteprima per i social |
| Collezione | Per riga: stampa, finitura, lingua, condizione (Near Mint di default), quantità |
| Import collezione | CSV di **Moxfield, ManaBox, Archidekt, Deckbox, Dragon Shield**, riconosciuti dall'intestazione |
| Cancellazione account | **Immediata**, con un pulsante per scaricare prima tutti i dati |
| Tappe | **Due**: A = account e deck, B = collezione e confronto con i deck (§3) |
| Senza credenziali OAuth | Il pulsante "Accedi" non compare; il resto del sito non cambia |

## 3. Tappe

Una sola specifica, due piani di implementazione. Alla fine di ognuno il sito si può mettere online.

- **Tappa A — account e deck:** accesso, sessioni, pagina account (export e cancellazione), deck con editor,
  import/export, statistiche, legalità, prezzo, pagina pubblica, privacy (§4–§6, §8–§11 per la parte che li riguarda).
- **Tappa B — collezione:** tabella e pagine della collezione, import/export CSV, valore, carte mancanti nei deck, export
  e cancellazione estesi alla collezione, privacy aggiornata (§7 e le aggiunte a §8–§11).

## 4. Account e accesso

### 4.1 Provider

| Provider | Protocollo | Scope | Cosa teniamo |
|---|---|---|---|
| Google | OpenID Connect con PKCE | `openid profile` | `sub` (id stabile), nome |
| Discord | OAuth 2 con PKCE | `identify` | `id`, `global_name` (o `username`) |

Niente scope `email`: non mandiamo email e non ci serve saperla. Senza email non si possono unire due account in
automatico; si collega il secondo provider a mano dalla pagina account (§4.4).

Il client OAuth è la libreria **`arctic`** (solo lo scambio OAuth: URL di autorizzazione, `state`, PKCE, token); niente
framework di autenticazione completo, perché sessioni e utenti stanno nelle nostre tabelle (§5). Il nome viene dal
token ID di Google e da `GET /users/@me` di Discord; il token d'accesso si usa una volta e non si salva.

### 4.2 Flusso

1. `/login` mostra un pulsante per ogni provider configurato e una riga sulla privacy (§9). Accetta `?next=` con un
   percorso interno (inizia con `/` e non con `//`): ci si torna dopo l'accesso.
2. `GET /auth/<provider>` crea `state` e il verificatore PKCE, li mette in un cookie `HttpOnly` di 10 minuti insieme a
   `next`, e rimanda al provider.
3. `GET /auth/<provider>/callback` controlla `state`, scambia il codice, legge l'id del provider e:
   - se `accounts` ha già quell'id, è un accesso;
   - altrimenti, se c'è già una sessione, collega il provider a quell'utente (§4.4);
   - altrimenti crea l'utente, con il nome del provider come nome visibile.
4. Crea la sessione (§4.3) e rimanda a `next` o alla home.

Un errore del provider (accesso negato, `state` sbagliato o scaduto) porta a `/login` con un messaggio tradotto, mai a
una pagina 500.

### 4.3 Sessioni

- Token di 32 byte casuali (base64url) nel cookie `tapped_session`: `HttpOnly`, `Secure` in produzione,
  `SameSite=Lax`, `Path=/`.
- Il database salva solo lo SHA-256 del token: chi legge un backup non può usare le sessioni.
- Durata 30 giorni, rinnovata quando ne mancano meno di 15. "Esci" cancella la riga e il cookie; dalla pagina account
  si può uscire da tutti i dispositivi.
- Un hook legge il cookie e mette l'utente in `event.locals.user` (o `null`). Una sessione scaduta si cancella al primo
  uso; le altre scadute le toglie la pulizia notturna (§11).
- Con una sessione ogni risposta HTML ha `Cache-Control: private, no-store`, perché l'intestazione mostra il nome
  dell'utente e nessuna cache intermedia deve conservarla.

### 4.4 Nome e provider collegati

- Il nome visibile (2–40 caratteri, non unico) compare sui deck pubblici come "di <nome>". Si cambia dalla pagina
  account.
- Niente foto profilo: un'immagine da Google o Discord sulle pagine pubbliche passerebbe l'IP di chi le guarda a quei
  servizi. Al suo posto, l'iniziale del nome.
- Dalla pagina account si collega l'altro provider (stesso flusso di §4.2 con una sessione aperta) e lo si scollega,
  purché ne resti almeno uno. Se il provider da collegare appartiene già a un altro utente, si mostra un errore e non si
  unisce nulla.

### 4.5 Sicurezza

- Tutte le modifiche passano da form action di SvelteKit o da endpoint `POST`/`PATCH`/`DELETE` interni: SvelteKit
  controlla già che l'`Origin` sia il nostro, e gli endpoint JSON richiedono `Content-Type: application/json`.
- Ogni lettura e modifica di un deck o della collezione controlla che appartenga all'utente della sessione; un deck
  privato di un altro utente risponde 404, non 403, per non rivelare che esiste.
- `next` accetta solo percorsi interni (§4.2).
- Vale il rate limit generale per IP della fase 1; in più, al massimo 30 import (deck o collezione) all'ora per utente.

## 5. Database

Le tabelle nuove si generano con Drizzle (`pnpm db:generate --name=...`), come le altre non partizionate.

**Niente chiavi esterne verso le tabelle delle carte:** l'import di Scryfall le svuota e le riempie di nuovo (fase 1,
`staging.ts`), e un vincolo lo bloccherebbe. Deck e collezione tengono `oracle_id` e `printing_id`; una carta che non c'è
più (raro: Scryfall cambia un id) compare come "carta non più disponibile" con il nome salvato nella riga.

### 5.1 Tappa A

```
users        id uuid PK, display_name text, created_at, updated_at
accounts     provider text, provider_user_id text, user_id → users ON DELETE CASCADE, created_at
             PK (provider, provider_user_id), UNIQUE (user_id, provider)
sessions     id text PK (sha256 del token, hex), user_id → users ON DELETE CASCADE, expires_at, created_at
             INDEX (user_id), INDEX (expires_at)
decks        id text PK (10 caratteri base62, casuali), user_id → users ON DELETE CASCADE,
             name text (1–100), format text NULL, description text (≤ 5000), visibility 'private' | 'public',
             cover_oracle_id uuid NULL, created_at, updated_at
             INDEX (user_id, updated_at), INDEX (visibility, updated_at)
deck_cards   deck_id → decks ON DELETE CASCADE, board 'commander' | 'main' | 'side' | 'maybe',
             oracle_id uuid, printing_id uuid NULL, card_name text, quantity smallint (1–250), added_at
             PK (deck_id, board, oracle_id)
```

- `printing_id` è la stampa preferita (per prezzo e immagine); `NULL` significa "la più economica" per il prezzo e
  l'immagine predefinita della carta per la vista.
- `card_name` è il nome inglese al momento dell'aggiunta: serve solo se la carta sparisce (§5) e per l'export.
- `updated_at` del deck cambia a ogni modifica delle sue carte: ordina "I miei deck" e la sitemap.

### 5.2 Tappa B

```
collection_items  id bigserial PK, user_id → users ON DELETE CASCADE, printing_id uuid, oracle_id uuid,
                  card_name text, finish 'nonfoil' | 'foil' | 'etched', lang text (codici Scryfall),
                  condition 'M' | 'NM' | 'SP' | 'MP' | 'PL' | 'PO' (default 'NM'),
                  quantity integer (1–9999), added_at, updated_at
                  UNIQUE (user_id, printing_id, finish, lang, condition), INDEX (user_id, oracle_id)
```

- `printing_id` è la stampa per set e numero; la lingua sta a parte perché Scryfall non ha ogni stampa in ogni lingua
  (fase 2: `cardmarket_id` quasi solo sull'inglese). Si risolve come in fase 2: la stampa nella lingua se esiste,
  altrimenti quella con lo stesso set e numero.
- Le condizioni sono quelle di CardTrader (Mint, Near Mint, Slightly Played, Moderately Played, Played, Poor), con le
  abbreviazioni dei CSV mappate (§7.3).
- `oracle_id` è ridondante ma serve al confronto con i deck (§7.4) senza passare dalle stampe.

## 6. Deck (tappa A)

### 6.1 Pagine

| Percorso | Chi | Contenuto |
|---|---|---|
| `/decks` | utente | I miei deck: nome, formato, numero di carte, legalità, prezzo, ultima modifica; "Nuovo deck", "Importa" |
| `/deck/<id>/<slug>` | proprietario; tutti se pubblico | Vista del deck (§6.4); `<slug>` dal nome, se manca o è vecchio si reindirizza (301) |
| `/deck/<id>/edit` | proprietario | Editor (§6.2) |
| `/account` | utente | Nome, provider, sessioni, export, cancellazione (§8) |

Le pagine per utenti senza sessione rimandano a `/login?next=...`.

### 6.2 Editor

- In alto nome, formato (lista dei formati di Scryfall, §6.5), visibilità, descrizione.
- Accanto alla lista, una **barra di ricerca** con il motore della fase 1: stessa sintassi, autocompletamento e, se è
  attivo, il linguaggio naturale della fase 3. Ogni risultato ha un "+" (main) e un menu per gli altri riquadri. Se il
  formato è Commander, la ricerca suggerisce di aggiungere `id<=<identità del comandante>` con un clic.
- La lista è divisa per riquadro (comandante, main, side, maybe) e, dentro, per tipo (creature, istantanei, …, terre);
  ogni riga ha quantità con +/−, spostamento tra riquadri, scelta della stampa (menu con le stampe di quella carta e il
  loro prezzo), rimozione.
- Ogni modifica si salva subito con una chiamata all'API interna (§6.7); se fallisce, la riga torna com'era e un toast
  lo dice. Niente pulsante "Salva".
- Statistiche e legalità (§6.5) si aggiornano a ogni modifica, calcolate nel browser con gli stessi moduli del server.
- L'editor richiede JavaScript; la vista del deck no.

Dai risultati di ricerca e dalla scheda carta, con una sessione, un pulsante **"Aggiungi a un deck"** apre un menu con i
deck modificati di recente e "Nuovo deck"; dalla scheda carta aggiunge la stampa che si sta guardando.

### 6.3 Import ed export in testo

**Import** (`/decks` → "Importa", oppure in un deck esistente: "Sostituisci da testo"), un'area di testo fino a 50 KB:

- righe `4 Lightning Bolt`, `4x Lightning Bolt`, `1 Lightning Bolt (M10) 146` (Arena, con set e numero), `SB: 2 Duress`
  (MTGO);
- intestazioni di sezione `Commander`, `Companion`, `Deck`, `Mainboard`, `Sideboard`, `Maybeboard`, `Considering`
  (con o senza `:`); nel formato MTGO una riga vuota separa main e sideboard; il compagno va in sideboard;
- il nome si cerca senza differenze di maiuscole e accenti: nome inglese, faccia anteriore delle carte a due facce
  (`Delver of Secrets`), nome completo con `//`, nomi stampati in altre lingue (`Fulmine`) e nomi alternativi
  (`flavor_name`);
- con set e numero si sceglie quella stampa; se set e numero non esistono si tiene la carta senza stampa.

Prima di salvare si mostra un'anteprima: carte riconosciute per riquadro, righe non riconosciute (con la riga originale e
il numero), avvisi. Si salva con le righe riconosciute; quelle non riconosciute si possono correggere nel testo e
riprovare.

**Export**, da scaricare in `.txt` o da copiare:

| Formato | Esempio |
|---|---|
| Arena | `Commander` / `Deck` / `Sideboard`, righe `4 Lightning Bolt (M10) 146` (set e numero se c'è la stampa) |
| MTGO | `4 Lightning Bolt`, riga vuota, sideboard; il comandante in testa al main |
| Lista semplice | `4 Lightning Bolt`, con i riquadri come intestazioni |

Il maybeboard si esporta solo nella lista semplice. Un export riletto dall'import dà lo stesso deck (test, §10).

### 6.4 Vista del deck

- Testata: nome, formato, autore, ultima modifica, badge di legalità, prezzo totale, pulsanti (Modifica, Esporta,
  "Copia nei miei deck" per gli altri utenti, Condividi: copia il link).
- Lista per riquadro e tipo con miniatura al passaggio del mouse (come nella ricerca), quantità, prezzo per riga;
  vista a immagini come nella ricerca.
- Statistiche (§6.5) e problemi di legalità.
- La descrizione è testo semplice: a capo rispettati, link non cliccabili (niente spam che passa da noi).

### 6.5 Statistiche e legalità

Si calcolano dai dati dell'indice in memoria (mana value, costo, tipi, legalità, identità di colore, prezzi), con un
modulo condiviso tra server e browser.

- **Conteggi:** carte per riquadro.
- **Curva:** main e comandante, terre escluse, colonne 0–6 e 7+, divise tra permanenti e non permanenti.
- **Colori:** simboli di mana nei costi (ogni ibrido conta per entrambi i colori) e terre per colore prodotto (dal campo
  `produced_mana` di Scryfall, che l'indice oggi non tiene e va aggiunto); identità di colore del deck.
- **Tipi:** creature, istantanei, stregonerie, artefatti, incantesimi, planeswalker, battaglie, terre.
- **Prezzo totale:** in euro, due colonne, Cardmarket (trend) e CardTrader (minimo), con la stampa scelta o, senza
  stampa, la più economica; "N carte senza prezzo" quando mancano. Il maybeboard non conta.

**Legalità** nel formato scelto (nessun formato = nessun controllo):

| Controllo | Regola |
|---|---|
| Carte | Ogni carta di main, side e comandante deve essere `legal` (o `restricted` con 1 copia) in quel formato |
| Dimensione | Main ≥ 60 nei formati costruiti; esattamente 100 con il comandante in Commander; 60 in Brawl standard, 100 in Brawl |
| Copie | Al massimo 4 (1 nei formati singleton) per nome, tranne terre base e carte che dicono di poterne avere un numero qualsiasi |
| Sideboard | Al massimo 15 nei formati costruiti; niente sideboard nei formati con comandante |
| Comandante | 1 creatura leggendaria (o carta che dice di poter essere il comandante); 2 se hanno Partner, Partner with, "Friends forever", Background o "Doctor's companion" compatibili |
| Identità | Ogni carta entro l'identità di colore dei comandanti |

Per i formati di cui non conosciamo le regole di costruzione (quelli rari dell'elenco di Scryfall) si controllano solo
le carte, e la pagina lo dice. Il maybeboard non conta mai.

### 6.6 Pagina pubblica e condivisione

- Un deck pubblico è visibile a chiunque abbia il link, è nella sitemap (nuovo blocco `decks`, ordinato per
  `updated_at`) e ha `<title>`, descrizione, URL canonico e anteprima social (`og:image` = immagine `art_crop` della
  carta di copertina: il comandante, altrimenti quella scelta, altrimenti la prima creatura del main).
- Un deck privato risponde 404 a tutti tranne il proprietario, ed è `noindex` anche per lui.
- Rendere privato un deck pubblico lo toglie dalla sitemap al prossimo rinnovo; la pagina risponde subito 404.
- Senza sessione la pagina pubblica non ha cookie né `private`: le cache possono tenerla come le altre pagine.

### 6.7 API interna

Endpoint JSON sotto `/api/me/` (non pubblici, solo con sessione, `Cache-Control: no-store`), usati dall'editor:

- `POST /api/me/decks`, `PATCH`/`DELETE /api/me/decks/<id>` (dati del deck);
- `PUT /api/me/decks/<id>/cards` con `{ board, oracleId, printingId?, quantity }` (quantità 0 = togli), `POST
  /api/me/decks/<id>/cards/move`;
- `POST /api/me/decks/import/preview` (testo → anteprima) e `POST /api/me/decks/<id>/import`;
- `GET /api/me/decks/recent` (menu "Aggiungi a un deck").

Le risposte d'errore usano gli stessi codici della fase 1 (`{ error: { code, message } }`).

### 6.8 Limiti per utente

| Cosa | Limite |
|---|---|
| Deck | 200 |
| Righe per deck (tutti i riquadri) | 500 |
| Copie per riga | 250 |
| Testo da importare | 50 KB |
| Nome / descrizione | 100 / 5000 caratteri |

Oltre il limite l'azione si rifiuta con un messaggio chiaro; i numeri stanno in un modulo di configurazione.

## 7. Collezione (tappa B)

### 7.1 Pagine

- `/collection`: totali (copie, carte diverse, valore Cardmarket e CardTrader), ricerca con la sintassi della fase 1
  ristretta alle carte possedute, vista a lista o a immagini come i risultati di ricerca, con quantità, finitura,
  lingua, condizione e prezzo per riga; "Importa", "Esporta", "Svuota".
- Scheda carta, con una sessione: riquadro **"Nella collezione"** con le copie possedute di quella stampa (per finitura,
  lingua e condizione), +/−, "Aggiungi" con i tre menu precompilati (finitura disponibile della stampa, lingua della
  pagina, Near Mint).
- Risultati di ricerca: un segno sulle carte possedute (qualsiasi stampa), solo con una sessione.

### 7.2 Valore

Per ogni riga, il prezzo della stampa e della finitura: Cardmarket (trend, foil se la riga è foil) e CardTrader (minimo
per lingua e finitura della fase 2, se c'è; altrimenti il minimo di quella finitura in qualsiasi lingua). Le condizioni
non cambiano il prezzo: le guide di prezzo della fase 2 non le distinguono, e la pagina lo dice.

### 7.3 Import ed export CSV

L'import accetta un file CSV fino a 10 MB e riconosce il formato dalle colonne dell'intestazione:

| App | Colonne usate per la stampa | Altre colonne |
|---|---|---|
| ManaBox | `Scryfall ID` | `Quantity`, `Foil`, `Language`, `Condition` |
| Archidekt | `Scryfall ID` (o `Edition Code` + `Collector Number`) | `Quantity`, `Finish`, `Language`, `Condition` |
| Moxfield | `Edition` + `Collector Number` | `Count`, `Foil`, `Language`, `Condition` |
| Dragon Shield | `Set Code` + `Card Number` | `Quantity`, `Printing`, `Language`, `Condition` |
| Deckbox | `Edition` (nome del set) + `Card Number` | `Count`, `Foil`, `Language`, `Condition` |

- Le intestazioni esatte si fissano nel piano con un file d'esempio per app in `tests/fixtures/collection/`; il
  riconoscimento non dipende dall'ordine delle colonne.
- Lingue e condizioni si mappano dai nomi di ogni app (`English`, `EN`, `Italian`; `Near Mint`, `NM`, `Lightly Played`,
  `LP`, `Good (Lightly Played)`, …) ai nostri codici; un valore sconosciuto diventa inglese o Near Mint, con un avviso.
- Una riga senza stampa trovata si cerca per nome (come l'import dei deck) e prende la stampa più recente, con un
  avviso; senza nome riconosciuto è un errore di riga.
- **Anteprima** prima di salvare: righe riconosciute, avvisi, errori (numero di riga e motivo), copie totali. Si sceglie
  **Aggiungi** (somma alle quantità esistenti) o **Sostituisci** (svuota e importa). Si salva tutto in una transazione.

**Export** CSV in due formati: Tapped (colonne nostre più `Scryfall ID`, che ogni app sopra sa leggere) e Moxfield.

### 7.4 Deck e collezione

Nella vista e nell'editor di un proprio deck:

- per ogni riga, le copie possedute (qualsiasi stampa e finitura) accanto a quelle richieste, con un segno quando
  mancano;
- in testa, **"Mancano N carte, circa X €"** (prezzo come in §6.5 sulle sole copie mancanti) con il pulsante "Esporta le
  mancanti" (lista semplice, da incollare nei carrelli di Cardmarket o CardTrader) e i link di acquisto della fase 2
  (affiliati se configurati);
- le carte di un deck non si "tolgono" dalla collezione: due deck che usano la stessa carta contano le stesse copie.

### 7.5 Limiti

Al massimo 100.000 righe di collezione per utente; file d'import fino a 10 MB.

## 8. Dati dell'utente: export e cancellazione

Nella pagina `/account`:

- **Scarica i miei dati:** un JSON con account (nome, provider collegati, date), deck con le carte e, nella tappa B, la
  collezione. Gli id dei provider si includono: sono dati dell'utente.
- **Esci da tutti i dispositivi:** cancella tutte le sessioni dell'utente.
- **Cancella l'account:** una conferma che spiega cosa si perde (con un link all'export) e un pulsante; la cancellazione
  è immediata e cancella utente, provider, sessioni, deck e collezione in cascata. I deck pubblici rispondono 404 e
  escono dalla sitemap al prossimo rinnovo.
- I backup notturni conservano i dati cancellati finché non scadono (`BACKUP_RETENTION_DAYS`, 14 giorni): la pagina
  privacy lo dice. Un ripristino da backup dopo una cancellazione richiede di ripeterla a mano (`docs/deploy.md`).

## 9. Privacy

La pagina privacy aggiunge una sezione **Account**, mostrata solo se l'accesso è attivo:

- con l'accesso via Google o Discord riceviamo un identificativo e il nome dell'account; non chiediamo l'email; link
  alle informative di Google e Discord;
- cosa conserviamo: nome visibile, provider collegati, deck, collezione, sessioni (con il token cifrato da un hash);
  niente IP;
- il cookie `tapped_session` è tecnico, serve solo a restare connessi e non richiede consenso;
- base giuridica: l'esecuzione del servizio richiesto;
- i deck pubblici sono visibili a tutti con il nome visibile dell'autore;
- export e cancellazione dalla pagina account, immediati; i backup scadono entro 14 giorni.

La sezione sulla collezione si aggiunge nella tappa B.

## 10. Test

- **Unitari:** parser dell'import testo (ogni formato, intestazioni, `SB:`, set e numero, righe non valide) e export
  (andata e ritorno); riconoscimento e mappatura dei 5 CSV dai file d'esempio; statistiche; legalità (formati costruiti,
  singleton, Commander con Partner e Background, restricted, terre base, "any number"); `next` sicuro; slug; token di
  sessione e hash.
- **Integrazione (Postgres in container):** callback OAuth con un provider finto (nuovo utente, accesso, collegamento,
  provider già usato da un altro), sessione (rinnovo, scadenza, logout, logout ovunque), permessi (deck privato altrui
  404, modifica altrui rifiutata), API dei deck, limiti, import collezione con Aggiungi e Sostituisci, export JSON,
  cancellazione in cascata, deck pubblici nella sitemap, `Cache-Control` con e senza sessione, sopravvivenza di deck e
  collezione a un import di Scryfall.
- **E2E:** con un provider OAuth finto, attivo solo con `TAPPED_FAKE_OAUTH=1` (mai nel deploy, come il traduttore finto
  della fase 3): accesso, creazione di un deck dalla ricerca, import da testo, pagina pubblica senza sessione, export,
  cancellazione; nella tappa B import CSV e carte mancanti.

## 11. Deploy

- Variabili nuove all'`app`: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`.
  Un provider senza le sue due variabili non compare; senza nessuno, l'accesso è spento. Gli URL di ritorno si
  costruiscono da `ORIGIN` (già impostata): `https://<dominio>/auth/google/callback` e `/auth/discord/callback`.
- `docs/deploy.md`: come creare le app OAuth su Google Cloud e su Discord, cosa scrivere nella schermata di consenso,
  quali URL di ritorno registrare.
- La pulizia delle sessioni scadute gira nel job notturno, come la pulizia del registro della fase 3.
- Nessun cambio a Caddy o Cloudflare: le pagine con sessione sono `private, no-store` (§4.3).

## 12. Fuori dalla fase 4

- Email e password, accesso con altri provider.
- Funzioni social: like, commenti, follower, deck in evidenza, ricerca tra i deck degli altri.
- Playtest, mano iniziale, probabilità.
- Cartelle, tag e versioni dei deck; storico del prezzo di un deck.
- Wishlist, liste di scambio, più collezioni o raccoglitori.
- Import di deck da un URL di Moxfield o Archidekt (andrebbe letto il loro sito).
- Un operatore di ricerca globale per la collezione (`in:collection`): la ricerca ristretta c'è nella pagina della
  collezione.
- API pubblica per deck e collezione.

## 13. Rischi aperti

- **Regole di legalità:** coprono i formati principali; casi rari (compagni con condizioni di costruzione, varianti di
  Partner) possono sfuggire. La pagina parla di "controllo automatico", e i casi scoperti diventano test.
- **Formati CSV:** le app cambiano le colonne senza avviso; ogni formato ha un file d'esempio nei test, e un'intestazione
  non riconosciuta dà un errore che elenca le colonne attese.
- **Nomi nei deck importati:** nomi ambigui (carte con lo stesso nome stampato in lingue diverse, token) si risolvono a
  favore della carta giocabile; i casi dubbi finiscono negli avvisi dell'anteprima.
- **Contenuti dei deck pubblici:** nomi e descrizioni offensivi o spam. Per ora: testo semplice, link non cliccabili,
  e il proprietario del sito può rendere privato un deck dal database (`docs/deploy.md`). Una funzione "segnala" è
  fuori dalla fase.
- **Schermata di consenso Google:** con i soli scope `openid profile` non serve la verifica dell'app, ma va pubblicata
  (non in "test") per gli utenti esterni.

## 14. Deviazioni accettate in implementazione (tappa A)

Differenze tra questa specifica e il codice (piano della tappa A, Task 1–18). Dove contrastano con le sezioni sopra,
vale questa.

- **Origine e URL di ritorno (§4.2, §11):** `adapter-node` 6 non legge più `ORIGIN`: senza un header del protocollo
  ogni richiesta è `https://<Host>`, che in produzione è giusto (Caddy passa l'host). Gli URL di ritorno di Google e
  Discord si costruiscono da `PUBLIC_SITE_URL`; `ORIGIN` è uscita dal compose. Il provider finto torna sempre al server
  che ha ricevuto la richiesta, e la sua pagina è `/auth/fake-provider` (su `/auth/fake` coprirebbe la rotta d'avvio).
  Gli e2e passano il protocollo con `PROTOCOL_HEADER`.
- **Collegamento (§4.4):** oltre a "provider già di un altro utente" c'è l'errore "hai già un altro account di questo
  provider" (`provider-linked`).
- **Prezzo (§6.5):** Cardmarket è il minimo della price guide, lo stesso numero della ricerca, non il trend.
- **Limite di copie (§6.5):** oltre ad "any number" valgono "up to seven/nine" (Seven Dwarves, Nazgûl). In Brawl può
  guidare un planeswalker leggendario, in Pauper Commander qualsiasi creatura; in Commander una sideboard dà "questo
  formato non ha sideboard".
- **Nomi nell'import (§6.3):** il nome intero di una carta vince sul nome della faccia di un'altra ("Swords to
  Plowshares" è anche il retro di "Emeritus of Truce").
- **Editor (§6.2):** sui telefoni la ricerca sta sopra la lista, non sotto; le carte aggiunte dalla ricerca dell'editor
  non hanno stampa (la più economica). "Sostituisci da testo" sta in fondo all'editor.
- **Export (§6.3):** `/deck/<id>/export?format=…`; anche `export`, come `edit`, non può essere uno slug.
- **Sitemap (§6.6):** un solo `decks.xml` fino a 20.000 deck pubblici (i più recenti), con un avviso nel log oltre.
- **Intestazione:** sotto i 400 px la scritta "Tapped" lascia il posto al solo simbolo, per far stare "Accedi".
- **Privacy (§9):** con l'accesso attivo cambiano anche introduzione e descrizione della pagina ("nessun account,
  nessun cookie" non sarebbe più vero).

## 15. Deviazioni accettate in implementazione (tappa B)

Differenze tra questa specifica e il codice (piano della tappa B, Task 1–14). Dove contrastano con le sezioni sopra,
vale questa.

- **Formati d'import (§7.3):** Moxfield non esporta un CSV ma una lista di testo (`1 Nome (SET) numero *F*`): l'import
  della collezione accetta quindi anche le liste di testo (finitura da `*F*`/`*E*`, inglese, Near Mint). Archidekt e
  Deckbox, negli export veri ricevuti, danno CSV di deck: senza intestazione (`quantità,nome`) e `Count,Name,Section`.
  Le colonne si riconoscono per alias, non per intestazioni fisse; ManaBox e Dragon Shield hanno file d'esempio
  scritti a mano, da verificare su un export reale. Un CSV con colonne sconosciute dà un solo errore con le sue
  colonne.
- **Import dei deck (§6.3):** accetta anche i CSV di Archidekt e Deckbox; `Section` decide il riquadro.
- **Stampa indovinata:** con il solo nome si prende la stampa cartacea più recente **con la finitura della riga** (una
  carta normale non finisce su un Secret Lair solo foil), con un avviso.
- **Valore (§7.2):** Cardmarket è il minimo della price guide, come in §14; i prezzi foil valgono anche per etched. Il
  prezzo CardTrader di una riga non foil è quello della fase 2 ("normale, altrimenti foil").
- **Quantità oltre 9999 (§5.2):** un import che sommerebbe oltre il limite tronca a 9999 invece di rifiutare.
- **Carte mancanti (§7.4):** le terre base non mancano mai; i link d'acquisto sono ricerche per nome (le mancanti
  valgono in qualsiasi stampa). Nell'editor le copie possedute arrivano anche per le carte appena aggiunte, con la
  risposta dell'API.
- **Collezione nella pagina (§7.1):** i totali sono sempre quelli dell'intera collezione, anche con un filtro; il
  filtro usa la sintassi della fase 1 su carta e stampa di ogni riga, 100 righe per pagina.
- **Deploy (§11):** `BODY_SIZE_LIMIT: 11M` all'`app` per i file da 10 MB.
