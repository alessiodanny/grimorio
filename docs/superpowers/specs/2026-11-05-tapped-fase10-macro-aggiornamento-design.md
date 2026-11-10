# Tapped — Fase 10: macro aggiornamento

- **Data:** 2026-11-05
- **Stato:** concordata con il proprietario (brainstorming del 2026-11-05). Le scelte segnate *(nostra scelta)* sono
  state proposte e non contestate, o lasciate a noi; le altre vengono dal proprietario.
- **Base:** fasi 1–9. Qui si descrive solo ciò che si aggiunge.

## 1. Obiettivo e perché

Il proprietario vuole **un unico grande aggiornamento**, non tante uscite piccole: tutte le funzionalità vanno online
insieme. Si costruiscono una alla volta, ciascuna con il proprio piano, su un ramo di rilascio comune.

| Parte | Cosa | Perché |
|---|---|---|
| A | Storico prezzi all'indietro da MTGJSON (90 giorni) | Lo storico parte dal 2026-10-28: grafici, tendenze e avvisi hanno bisogno di mesi, non di giorni |
| B | Andamento del prezzo nelle liste, e il prezzo nei risultati di ricerca | Capire scorrendo una lista quali carte salgono e quali scendono |
| C | Valore della collezione nel tempo | Sapere quanto vale la collezione e come si muove |
| D | Mano di prova e statistiche del deck | Capire come funziona il mazzo: pescate, terre, quanto è veloce |
| E | Avvisi: centro avvisi, notifiche push, sito installabile | Serve a F e G; primo passo verso un'app |
| F | Lista dei desideri con avvisi di prezzo | Comprare al momento giusto |
| G | Ricerche salvate con avviso delle carte nuove | Ritrovare le ricerche abituali; sapere quando esce qualcosa che interessa |
| H | Riconoscimento della carta da foto | **Da progettare** in un brainstorming a parte, dopo questo documento (§10) |

**Ordine di costruzione** *(nostra scelta)*: A → B → C → D → E → F → G → H. B e C usano lo storico di A; F e G
usano gli avvisi di E; H per ultima perché è la più grossa e incerta.

**Rimosso dalla lista:** il confronto tra collezione e deck con l'acquisto delle mancanti. Esiste già (fase 4
«Mancano N carte», fase 5 «Compra le carte che mancano» → `/buy?deck=…` con solo le mancanti).

**Non obiettivi:** un'app nativa (progetto a parte, dopo questo aggiornamento); email; avvisi più di una volta al
giorno; storico oltre i 90 giorni di MTGJSON; una cache delle pagine per l'uso senza rete.

**Da evitare (fallimento anche se "funziona"):**
- pagine più lente: risultati, deck e collezione restano entro i limiti di peso e di tempo di oggi (`deploy/measure-p95.ts`);
- un segno di andamento che vuol dire cose diverse in posti diversi;
- statistiche della mano di prova presentate come più precise di quanto sono;
- notifiche invadenti (più di una push al giorno, push che non si possono spegnere);
- mescolare due misure di prezzo diverse nella stessa linea senza dirlo.

## 2. Vincoli comuni

- Testi in `messages/it.json` e `messages/en.json`; indirizzi `/it/…` e `/en/…` come oggi.
- Nessun dato personale verso Scryfall, MTGJSON o altri servizi esterni. Le notifiche push passano dai servizi dei
  browser (Google, Apple, Mozilla) **cifrate** secondo lo standard Web Push: è detto nella pagina della privacy.
- Il verso di un prezzo si legge sempre da freccia **e** parole o segno, mai dal solo colore.
- Grafici: stessi colori, stile e regole della fase 7 (`PriceChart`): disegnati dal server in SVG, legenda, tabella
  dei dati dietro «Mostra i dati».
- Le funzioni per gli utenti con account (C, F, G, avvisi) sono visibili solo al proprietario dei dati. Cancellare
  l'account cancella tutto (chiavi esterne con `ON DELETE CASCADE`).

## 3. Parte A — Storico prezzi all'indietro

| Tema | Decisione |
|---|---|
| Fonte | MTGJSON `AllPrices` (pubblico, gratuito): `paper → cardmarket → retail → normal/foil`, prezzi in EUR per giorno, 90 giorni |
| Quando | **Una volta sola**, con un comando (`pnpm backfill:mtgjson`) lanciato a mano nel container `worker`. Documentato in `docs/deploy.md`. Non diventa un job periodico |
| File conservato | MTGJSON tiene solo gli ultimi 90 giorni e la finestra avanza ogni giorno: aspettare il rilascio unico vorrebbe dire perdere lo storico. Il file `AllPrices.json.gz` (gzip: Node lo legge senza librerie in più) si **scarica prima del rilascio, appena possibile, e si conserva sul VPS** in `/opt/tapped/mtgjson/AllPrices-<data>.json.gz` (decisione del proprietario; il download è rimandato di qualche giorno). Ogni giorno di ritardo toglie il giorno più vecchio: il 2026-11-05 coprirebbe circa dal 6 agosto, da fine gennaio 2027 non resterebbe niente prima del 28 ottobre. Il comando legge quel file, non lo scarica. Gli identificativi (`AllIdentifiers`) si possono scaricare al rilascio: gli `uuid` di MTGJSON restano gli stessi |
| Dove scrive | `cardmarket_price_history`, colonne `trend` e `trend_foil`, nello stesso formato di oggi (una riga solo quando il valore cambia). Le altre colonne restano vuote |
| Quali giorni | Solo quelli **prima della prima riga nostra** per quel prodotto. Dove abbiamo dati nostri, vincono i nostri. Rilanciarlo non duplica niente |
| Collegamento | `uuid` di MTGJSON → `scryfallId` (da `AllIdentifiers`) → `printings.cardmarket_id`, lo stesso prodotto che legge il grafico della pagina carta |
| CardTrader | Resta com'è: lo storico CardTrader parte dal 2026-10-28 |
| Partizioni | Il comando crea le partizioni mensili passate che mancano (`<tabella>_yYYYYmMM`) |

**Verifica prima di scrivere (blocca il comando se fallisce).** Il «retail» Cardmarket di MTGJSON deve essere la stessa
misura del nostro `trend`. Il comando confronta i giorni in comune (dal 2026-10-28) su un campione di almeno 1.000
prodotti: se la differenza mediana supera il **5%**, non scrive nulla e stampa il confronto. In quel caso si torna dal
proprietario: non si mescolano due misure diverse.

**Cosa cambia nelle pagine.**
- Il grafico della pagina carta e la tendenza funzionano senza modifiche.
- Sotto il grafico, quando il periodo mostrato comprende giorni importati, una nota piccola: «Prima del 28 ottobre
  2026: dati MTGJSON» (in inglese «Before 28 October 2026: MTGJSON data») *(nostra scelta)*.
- Il messaggio della fase 7 «lo storico c'è dal…» usa la prima data effettiva dello storico della stampa, non più una
  data fissa.
- I lettori di `low`, `avg30` e delle colonne foil diverse da `trend_foil` non devono interpretare le righe importate
  (vuote in quelle colonne) come «prezzo sparito». Chi costruisce verifica chi legge quelle colonne dallo storico.

## 4. Parte B — Andamento del prezzo nelle liste

### 4.1 Il segno

| Tema | Decisione |
|---|---|
| Aspetto | «▲ 12%» in salita, «▼ 8%» in discesa, accanto al prezzo |
| Calcolo | Lo stesso della pagina carta (`trendOf`, fase 7 §4): trend Cardmarket di oggi contro 30 giorni fa, almeno 7 giorni di storico; senza Cardmarket, il minimo CardTrader |
| Soglia | Il segno compare **solo da ±10%**, la stessa soglia di «in salita / in discesa» della pagina carta *(nostra scelta)* |
| Stabile o senza dati | Niente *(nostra scelta)* |
| Testo completo | Al passaggio del mouse (`title`) e per i lettori di schermo: «In salita: +12% in 30 giorni (trend Cardmarket)» |
| Finitura | Quella del prezzo mostrato accanto (normale, o foil per la riga foil) |
| Prezzo accanto | Resta quello che le liste mostrano oggi: il **minimo Cardmarket credibile** (`cm` dell'indice, fase 2). Il segno misura il trend e lo dice nel testo completo, come già fa la pagina carta *(nostra scelta)* |
| Stampa del segno | Quella del prezzo mostrato. Nel deck, una riga senza stampa scelta mostra il minimo tra le stampe: il segno è della stampa che dà quel minimo *(nostra scelta)* |

**Calcolo una volta per notte** *(nostra scelta)*: il job dei prezzi, alla fine, scrive per ogni stampa e finitura la
variazione a 30 giorni e la sua fonte in una tabella (per esempio `price_trends`). Le liste la leggono in un colpo
solo, senza scorrere lo storico a ogni richiesta. La pagina carta continua a calcolarla dallo storico, con la stessa
funzione, quindi i due numeri coincidono.

### 4.2 Dove

- **Lista del deck** (`DeckList`): accanto al prezzo che c'è già.
- **Collezione:** accanto al valore di ogni riga *(nostra scelta)*. Qui il prezzo accanto è il trend Cardmarket (§5).
- **Risultati di ricerca:** oggi il prezzo non c'è. Si aggiungono **il prezzo e il segno** (decisione del
  proprietario):
  - prezzo = lo stesso della lista del deck: il minimo Cardmarket credibile della stampa mostrata, normale (foil se la
    stampa esiste solo foil);
  - griglia: una riga piccola sotto l'immagine *(nostra scelta)*;
  - vista testo e vista divisa: accanto al nome *(nostra scelta)*;
  - senza prezzo: niente, nessun trattino.
- La pagina dei risultati (60 carte) resta entro i limiti di peso e di tempo di oggi.

## 5. Parte C — Valore della collezione nel tempo

In cima alla pagina della collezione, visibile solo al proprietario.

| Tema | Decisione |
|---|---|
| Linea 1 | **«Le tue carte di oggi ai prezzi di allora»**: per ogni giorno, la collezione di oggi (stesse righe, stesse quantità) moltiplicata per i prezzi di quel giorno. Copre subito i 90 giorni di A |
| Linea 2 | **«Valore reale»**: il valore salvato ogni notte. Parte dal giorno del rilascio e si allunga da lì. Il passato non si ricostruisce: la collezione registra solo `added_at` e la quantità attuale, non le carte tolte né le quantità cambiate |
| Prezzo | **Il valore della collezione passa al trend Cardmarket** della finitura di ogni riga (decisione del proprietario), condizioni ignorate come oggi. Oggi `src/lib/server/collection/value.ts` usa il minimo Cardmarket credibile (`cm` dell'indice): cambia lì, così totale, ordinamento per valore, linea 1 e linea 2 usano la stessa misura. Per la linea 1, lo storico `trend`/`trend_foil`. Il segno di B accanto alle righe della collezione misura lo stesso trend. Il totale che le persone vedono cambia: la pagina lo dice per qualche settimana con una nota *(nostra scelta)* |
| Salvataggio linea 2 | Il job dei prezzi, alla fine, scrive per ogni utente con una collezione il valore del giorno (per esempio `collection_value_daily`: utente, data, valore in centesimi, numero di copie). Chi svuota la collezione ha 0 |
| Periodi | 30 giorni, 90 giorni (di partenza), 1 anno, come la pagina carta |
| Riepilogo | Sopra il grafico: valore di oggi e variazione della **linea 1** nel periodo, per esempio «▲ 4% in 30 giorni». La linea 1 misura il mercato, non gli acquisti |
| Chi si è mosso di più | Le **5 carte salite** e le **5 scese** di più **in euro** nel periodo (variazione × quantità), sulla base della linea 1 *(nostra scelta: in euro, perché una carta da 20 centesimi che raddoppia non deve coprire una da 50 € che perde il 15%)* |
| Carte senza prezzo nel passato | Stampe uscite nel periodo, prodotti che MTGJSON non ha, buchi nello storico. La linea 1, il riepilogo e le 5 su e giù contano **solo le righe con un prezzo per tutto il periodo scelto**, e la pagina lo dice: «calcolato su 812 carte di 840» *(nostra scelta: contarle 0 farebbe salire il valore il giorno in cui una carta riceve un prezzo)* |
| Collezione vuota | Né grafico né riepilogo |

## 6. Parte D — Mano di prova e statistiche del deck

### 6.1 Dove

Una pagina nuova del deck, `/deck/[id]/prova` (in inglese lo stesso indirizzo sotto `/en/`), raggiungibile dalla pagina
del deck come `/budget` *(nostra scelta)*. La vede chi può vedere il deck. Contano le carte di **main** e
**commander**; sideboard e «forse» no. Con meno di 7 carte la pagina lo dice e non simula.

### 6.2 Prova a mano

- **«Nuova mano»**: mescola e pesca 7 carte. Il mescolamento usa `crypto.getRandomValues`.
- **«Mulligan»**: regola London. Si ripescano 7 carte e se ne mettono in fondo tante quanti i mulligan fatti, scelte
  dalla persona.
- **«Pesca»**: passa al turno successivo e aggiunge una carta. Si vedono il turno, le carte rimaste nel mazzo e le terre
  in mano.
- **In gioco / in pescata**: un interruttore. In gioco non si pesca al primo turno.
- **Commander**: il comandante (o i due, con i partner) resta da parte, sempre visibile e disponibile. Il primo
  mulligan è gratuito, come nelle partite multigiocatore.
- Le carte si mostrano con l'immagine piccola. Funziona sul telefono.

### 6.3 Statistiche

Calcolate nel browser su **10.000 partite simulate**, in un Web Worker, per «in gioco» e «in pescata». Devono finire
entro 2 secondi su un telefono di fascia media. Con lo stesso seme danno lo stesso risultato, così si possono testare.

| Statistica | Cosa dice |
|---|---|
| Terre nella mano iniziale | Probabilità di 0–1, 2–4, 5 o più terre nelle prime 7 |
| Terra a ogni turno | Probabilità di aver giocato una terra a ogni turno fino al 1°, 2°, 3°, 4° |
| Terre pescate | Media delle terre viste (mano + campo) al turno 2, 3, 4, 5 |
| Poche o troppe terre | Poche: meno di 3 terre in gioco al turno 4. Troppe: 7 o più terre viste entro il turno 6 *(nostra scelta sulle soglie)* |
| Giocare in curva | Per i turni 1–4: probabilità di lanciare almeno una magia, e di lanciarne una con costo uguale al turno |
| Carte chiave | Turno medio in cui una carta chiave è in mano **e** lanciabile; probabilità di riuscirci entro il turno 4, 5, 6 |

- Ogni probabilità si scrive in numero e in parole, per esempio «75% (3 mani su 4)».
- Le statistiche partono dalla mano di 7 **senza mulligan**, e la pagina lo dice *(nostra scelta: una regola di
  mulligan automatica sarebbe un'altra ipotesi nascosta)*.

**Carte chiave.**
- Nel deck si possono segnare con una stella fino a **5 carte chiave**, salvate con il deck (per esempio una colonna in
  `deck_cards`).
- Le segna il proprietario dalla pagina di prova o dall'editor. Chi guarda un deck altrui vede le stelle del
  proprietario e non le cambia.
- Nei deck Commander il comandante conta in automatico come carta chiave, sempre in mano.
- Senza stelle e senza comandante la riga «Carte chiave» non compare.

### 6.4 Come gioca la simulazione

A ogni turno: pesca (non al primo in gioco), gioca una terra, poi lancia la rampa che può permettersi, poi la magia più
cara che riesce a pagare, e ripete finché resta mana.

| Elemento | Regola |
|---|---|
| Terre | Carte con il tipo Terra sul fronte. Tra più terre in mano gioca quella che dà il colore che manca. Le terre che il testo dice entrare sempre tappate danno mana dal turno dopo |
| Fetch land | Terre senza `produced_mana` il cui testo cerca una terra e la mette sul campo: contano come terre di **tutti i colori del mazzo** |
| Artefatti che danno mana | Permanenti non creatura con `produced_mana`. La quantità si legge dal testo della carta (Sol Ring vale 2, «un mana di qualsiasi colore» vale 1). Danno mana dal turno in cui entrano |
| Creature che danno mana | Creature con `produced_mana`: danno mana dal turno dopo |
| Magie che mettono terre in gioco | Riconosciute dal testo («cerca… carta terra… sul campo di battaglia»): contano come terre in più dal turno dopo |
| Rituali e magie una tantum | Non contano |
| Colori | Si paga solo con fonti dei colori giusti (`produced_mana` di Scryfall, già nell'indice). Ibrido: uno dei due colori. Phyrexiano: pagabile senza colore. Generico: qualsiasi mana. `{C}`: solo una fonte incolore. X vale 0 |
| Pescate in più, avversari, interazione | Ignorate |

- La pagina elenca le semplificazioni e le **carte che il simulatore conta come mana**, con quanto danno, così si vede
  subito se una è stata saltata.
- Il riconoscimento dal testo funziona sulla maggior parte delle carte e non su tutte: va detto.

## 7. Parte E — Avvisi

### 7.1 Centro avvisi

- Una campanella nella barra in alto per chi ha un account, con il numero degli avvisi non letti («9+» oltre 9).
- Porta a `/notifications`: l'elenco degli avvisi, il più recente in alto, ognuno con il proprio link. Aprire la
  pagina li segna come letti.
- Gli avvisi si tengono 90 giorni *(nostra scelta)*.

### 7.2 Notifiche push

- Standard Web Push, con chiavi VAPID nelle variabili d'ambiente (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`,
  `VAPID_SUBJECT`). Senza chiavi le push sono spente e il centro avvisi funziona lo stesso.
- Si attivano dall'account con un pulsante, per ogni dispositivo. Il browser chiede il permesso solo dopo il clic, mai
  all'apertura del sito.
- Al massimo **una push al giorno per persona**, con un riepilogo, per esempio «2 carte sotto la tua soglia, 1 ricerca
  con carte nuove». Toccandola si apre `/notifications`.
- Le iscrizioni che il servizio push dichiara scadute (404/410) si cancellano.

### 7.3 Sito installabile

- Manifest (nome Tapped, icone 192, 512 e maschera, apertura a tutto schermo, colori del tema scuro) e service worker.
- Il service worker gestisce **solo** push e clic sulle notifiche. Nessuna cache delle pagine in questa fase *(nostra
  scelta: una cache sbagliata mostra un sito vecchio)*.
- Su iPhone le push funzionano solo dal sito aggiunto alla schermata Home. Nell'account, su Safari per iPhone fuori
  dalla schermata Home, si spiega come fare («Condividi» → «Aggiungi alla schermata Home») invece del pulsante.

### 7.4 Quando partono gli avvisi

Una volta al giorno, **dopo il job dei prezzi**, che a sua volta viene dopo l'import (crontab: 04:00 import, 05:00
prezzi, che dura fino a 95 minuti). È un passo separato (per esempio `worker/alerts.ts`) avviato quando i prezzi
finiscono. Se fallisce non fa fallire i prezzi, e il giorno dopo non manda avvisi doppi.

### 7.5 Impostazioni

Nell'account, interruttori per tipo di avviso (soglie della lista dei desideri, carte nuove delle ricerche salvate) e
per le push. La pagina della privacy dice cosa si salva e chi consegna le push.

## 8. Parte F — Lista dei desideri

| Tema | Decisione |
|---|---|
| Aggiungere | Dalla pagina della carta, pulsante «Desidero» (senza account: porta al login). Si sceglie: una **stampa qualsiasi** o **questa stampa**, e normale o foil (solo le finiture che esistono) |
| Condizioni | Facoltative, anche entrambe: **sotto X €**, e **scende di Y%** rispetto al prezzo al momento dell'aggiunta. Senza condizioni la carta sta in lista senza avvisi |
| Prezzo controllato | **Minimo CardTrader Near Mint**, cioè una copia che si può comprare davvero. «Questa stampa»: nella lingua della stampa. «Stampa qualsiasi»: la più economica tra le stampe in inglese *(nostra scelta: le stampe in altre lingue abbasserebbero il prezzo con copie che non tutti vogliono)* |
| Senza prezzo CardTrader | Nessun avviso; in lista si vede il trend Cardmarket come riferimento |
| Senza prezzo all'aggiunta | Il calo in percentuale si misura dal primo prezzo CardTrader che compare dopo l'aggiunta *(nostra scelta)* |
| Quante volte | Una volta sola, quando la condizione diventa vera. Si riarma quando torna falsa |
| Pagina | `/wishlist`, dal menu dell'utente: miniatura, nome, stampa o «qualsiasi stampa», finitura, soglie; modifica e rimozione |
| Prezzi in pagina | Il **minimo CardTrader NM**, cioè il prezzo che fa scattare gli avvisi, e accanto il trend Cardmarket come riferimento. Il segno di B compare solo per «questa stampa», accanto al trend Cardmarket di cui misura l'andamento. Per «stampa qualsiasi» niente segno: la stampa più economica può cambiare da un giorno all'altro *(nostra scelta)* |
| Comprare | «Compra queste carte» porta all'ottimizzatore d'acquisto con le carte della lista, come `?deck=` (per esempio `/buy?wishlist=1`). L'ottimizzatore ragiona per nome della carta, con un solo filtro foil per tutto l'ordine: la lista gli passa i nomi, e la pagina dice che stampa e finitura scelte nella lista non vengono imposte *(nostra scelta: cambiare l'ottimizzatore della fase 5 è un lavoro a parte)* |
| Pagina carta | Se la carta è già in lista lo dice e permette di modificarla |
| Limite | 200 carte per persona *(nostra scelta)* |

## 9. Parte G — Ricerche salvate

| Tema | Decisione |
|---|---|
| Salvare | Pulsante «Salva ricerca» nella pagina dei risultati, con un nome (fino a 60 caratteri) |
| Linguaggio naturale | Si salva la sintassi già tradotta, quella che la pagina mostra; non si ritraduce ogni giorno |
| Dove si trovano | Nell'account (elenco con rinomina, cancellazione, avviso sì/no) e in home, sotto la barra, come link ai risultati, per chi ha un account |
| Avviso | Facoltativo: quando escono **carte nuove** che corrispondono. Le ristampe di carte vecchie non contano *(nostra scelta)* |
| Carta nuova | Una carta (oracle) che compare per la prima volta nel database. L'import registra il giorno in cui vede ogni oracle per la prima volta (per esempio `oracle_first_seen`). Al primo avvio tutte le carte esistenti sono segnate come già viste |
| Contenuto dell'avviso | «3 nuove carte per Draghi rossi», con l'elenco delle carte nuove (fino a 20) e i link alle loro pagine |
| Limite | 20 ricerche salvate per persona *(nostra scelta)* |

## 10. Parte H — Riconoscimento da foto

Da progettare in un brainstorming a parte, subito dopo l'approvazione di questo documento, con un documento suo. Il
rilascio unico aspetta anche H. Se H si rivela molto più lunga delle altre, il proprietario decide se aspettarla o farla
uscire dopo.

## 11. Test

- **A:** collegamento MTGJSON → prodotto; solo i giorni prima dei nostri; formato a soli cambiamenti; rilancio senza
  duplicati; blocco oltre il 5% di differenza; nota sotto il grafico.
- **B:** segno a ±10% e niente sotto; stessa variazione tra lista e pagina carta; testo per i lettori di schermo; prezzo
  e segno nelle tre viste dei risultati.
- **C:** linea 1 con una collezione nota e uno storico noto; linea 2 scritta dal job; riepilogo; 5 su e 5 giù in euro.
- **D:** mulligan London e mulligan gratuito Commander; statistiche esatte su mazzi costruiti apposta (per esempio solo
  terre, nessuna terra); riconoscimento di rampa e fetch land su un elenco di carte vere; colori, ibrido e phyrexiano;
  stesso seme, stesso risultato; tempo entro 2 secondi.
- **E:** una sola push al giorno; iscrizioni scadute cancellate; avvisi letti all'apertura; nessun doppione se il
  passo degli avvisi riparte.
- **F:** soglia in euro e in percentuale, scatto una volta sola e riarmo; prezzo «stampa qualsiasi»; passaggio a `/buy`.
- **G:** solo carte nuove, non ristampe; prima esecuzione senza avvisi per le carte già presenti; ricerca in linguaggio
  naturale salvata come sintassi.

## 12. Lasciato a chi costruisce

Nomi di tabelle, moduli e messaggi; come leggere `AllPrices` senza caricarlo tutto in memoria; misure esatte dei
segni e del grafico; come assegnare le fonti di mana ai costi nella simulazione; la libreria per Web Push; come il
passo degli avvisi carica l'indice di ricerca fuori da SvelteKit; la divisione in piani (uno per parte, o parti
piccole insieme).

## 13. Fuori ambito

- App nativa ed email.
- Storico oltre 90 giorni; importazioni MTGJSON periodiche.
- Cache delle pagine per l'uso senza rete.
- Mulligan automatico nelle statistiche, interazione e pescate extra nella simulazione.
- Avvisi sulle ristampe, avvisi più frequenti di una volta al giorno.
