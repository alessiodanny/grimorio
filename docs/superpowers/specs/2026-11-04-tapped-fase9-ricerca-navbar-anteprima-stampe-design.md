# Tapped — Fase 9: ricerca nella barra in alto e immagini nelle stampe

- **Data:** 2026-11-04
- **Stato:** concordata con il proprietario (brainstorming del 2026-11-04). Le scelte segnate *(nostra scelta)* sono
  state proposte e non contestate; le altre vengono dal proprietario.
- **Base:** fasi 1–8. Qui si descrive solo ciò che si aggiunge.

## 1. Obiettivo e perché

Due fastidi concreti del proprietario:

1. **Ricerca da ogni pagina.** «Ero nella pagina di una carta e devo andare per forza nella dashboard»: per cercare
   un'altra carta oggi si torna alla home. Serve una barra di ricerca nella barra in alto, che funzioni come quella
   della home.
2. **Vedere l'illustrazione delle varianti.** La tabella delle stampe sulla pagina carta è solo testo: set, numero,
   lingua, prezzi. Per capire com'è una variante bisogna aprirla.

Successo: dalla pagina di una carta si fa una nuova ricerca senza cambiare pagina prima; scorrendo le stampe si
riconosce a colpo d'occhio ogni variante e la si vede in grande senza aprirla.

**Non obiettivi:** vista a griglia delle stampe, raggruppamento per illustrazione, filtri sulle stampe, immagine
ritagliata dell'illustrazione (proposti e scartati per ora). Nessun cambiamento alla barra grande di home e risultati.

**Da evitare (fallimento anche se "funziona"):** due barre di ricerca generale sulla stessa pagina; una pagina carta che
diventa lenta o pesante per le immagini; una barra in alto che sul telefono spinge fuori il resto della riga.

## 2. Barra di ricerca in alto

### 2.1 Comportamento

| Tema | Decisione |
|---|---|
| Dove | Nella barra in alto (`src/routes/+layout.svelte`), tra il logo e i link Set/Sintassi |
| Quali pagine | Tutte **tranne la home (`/`) e i risultati (`/search`)**, che hanno già la barra grande *(nostra scelta)*. **C'è anche nell'editor del deck e nella collezione** (decisione del proprietario), anche se lì la pagina ha già un campo di ricerca con un altro scopo: aggiungere carte al deck, filtrare la propria collezione. Il segnaposto «Cerca una carta…» distingue la ricerca generale |
| Cosa fa | È la stessa `SearchBar` della home: parole della sintassi colorate, suggerimenti (nomi, chiavi, valori), avvisi e errori della sintassi. Invio porta a `/search?q=…` come la home |
| Valore iniziale | Vuota. Non riprende la query dell'ultima ricerca. La barra sta nel layout, che resta tra una pagina e l'altra: si svuota a ogni cambio di pagina e dopo l'invio *(nostra scelta)* |
| Modalità | Usa la modalità salvata nel browser dalla home (`loadMode()`: sintassi o linguaggio naturale, fase 3). In linguaggio naturale invia la frase con `NlSearch` come la home, con lo stato "in traduzione" e "Annulla". **Nessun interruttore di modalità nella barra in alto** *(nostra scelta)*. Senza la chiave del linguaggio naturale (`nlEnabled` falso) è sempre sintassi |
| Pallini dei colori e filtri | Non ci sono nella barra in alto: restano in home e nei risultati *(nostra scelta)* |
| Dopo l'invio | Si arriva alla pagina dei risultati, dove la barra in alto non c'è e la query è nella barra grande |
| Tasto `/` | Su ogni pagina dove la barra in alto c'è, `/` mette il cursore nella barra (stessa regola di `keyToAction`: non scatta se si sta già scrivendo in un campo o con Ctrl/Cmd/Alt). Esc toglie il cursore. La guida delle scorciatoie (`KeyboardHelp`) dice già «/ cerca»: vale anche qui *(nostra scelta)* |
| Chi gestisce `/` | Un solo gestore per pagina. Oggi `ResultsSection` (risultati e pagina di un set) cerca `[data-search] input` e lo seleziona; solo la pagina dei risultati ha un `data-search`, e lì la barra in alto non c'è. La barra in alto **non** porta `data-search`: sul telefono, finché è chiusa, il suo campo non c'è, e il gestore di `ResultsSection` non saprebbe aprirla. Sulla pagina di un set quel gestore non trova `[data-search]` e lascia passare il tasto; il layout ha il proprio gestore, che apre la barra (sul telefono) e ci mette il cursore, e ignora il tasto se un altro gestore l'ha già usato (`event.defaultPrevented`). Nell'editor del deck e nella collezione `/` porta alla barra in alto, non al campo della pagina *(nostra scelta)* |
| Pagina carta | La pagina carta usa già Esc per tornare indietro (fase 1): se il cursore è nella barra, Esc toglie solo il cursore e non torna indietro |

### 2.2 Aspetto

- **Computer (da 640 px in su):** barra compatta, alta come i link della barra in alto, larga al massimo circa 24 rem,
  che si allarga nello spazio libero. Segnaposto «Cerca una carta…» (in inglese «Search for a card…»), piccolo
  indicatore `/` sulla destra quando è vuota e senza cursore. I suggerimenti si aprono sotto la barra, sopra il
  contenuto della pagina.
- **Telefono (sotto 640 px):** al posto della barra c'è un pulsante con la lente (etichetta accessibile «Cerca»).
  Toccandolo, la barra si apre a tutta larghezza dentro la barra in alto e copre logo e link, con il cursore già dentro
  e un pulsante per richiuderla. Anche Esc la richiude. Dopo l'invio si chiude da sola. Per non confonderlo con
  l'«Annulla» che `SearchBar` mostra durante una traduzione in linguaggio naturale, il pulsante è una × con etichetta
  accessibile «Chiudi la ricerca». Chiudere la barra annulla anche una traduzione in corso *(nostra scelta)*.
- Stessi colori, bordi e anello del cursore della barra della home (tema scuro, colore d'accento). Riferimento visivo:
  la bozza `navbar-ricerca.html` del brainstorming.

### 2.3 Note per chi costruisce

- `SearchBar` oggi è pensata per la home e i risultati (dimensioni, `autofocus`). Serve una variante compatta, con
  le stesse funzioni: un'opzione della stessa componente è preferibile a una copia.
- La logica di invio della home (sintassi → `goto(searchPath(q))`, linguaggio naturale → `NlSearch`) va messa in un
  punto solo, usato dalla home e dalla barra in alto. La pagina dei risultati tiene la propria: conserva vista,
  ordinamento e pagina dell'indirizzo, che le altre pagine non hanno.
- Su pagine dove la barra non c'è (home, risultati) il tasto `/` continua a funzionare come oggi sulla barra grande.

## 3. Immagini nella tabella delle stampe

Riferimento visivo: opzione C della bozza `varianti-anteprima-v2.html`.

| Tema | Decisione |
|---|---|
| Miniatura | Nuova prima colonna della tabella delle stampe (pagina carta): l'immagine piccola di ogni stampa (`smallImage`), circa 30 px di larghezza, angoli arrotondati come le carte. Sempre visibile, anche sul telefono |
| Anteprima | Passando il mouse su una riga compare accanto la carta più grande (circa 144 px, come l'anteprima del deck in `DeckList`), fissa sullo schermo, che non sposta né allunga la tabella; vicino al fondo dello schermo si apre verso l'alto; sparisce uscendo dalla riga o scorrendo la pagina |
| Tastiera | Quando il focus è sul link di una riga (Tab), compare la stessa anteprima; sparisce quando il focus esce *(nostra scelta)* |
| Telefono | Niente anteprima grande: restano le miniature. Toccare la riga porta alla stampa come oggi *(nostra scelta)* |
| Stampa corrente | La riga resta evidenziata in oro come oggi |
| Carte a due facce | Miniatura e anteprima mostrano il fronte *(nostra scelta)* |
| Stampe senza immagine | Al posto della miniatura un riquadro vuoto delle stesse dimensioni; nessuna anteprima *(nostra scelta)* |
| Caricamento | Miniature con `loading="lazy"` e dimensioni fisse, così la tabella non salta mentre arrivano. Le 100 righe massime (fase 1) restano |
| Accessibilità | Miniatura e anteprima sono decorative (`alt=""`): la riga dice già set, numero e lingua |
| «Vedi tutte le stampe» | Il link porta ai risultati di ricerca, che hanno già la vista a griglia: non cambia |

### 3.1 Dati

- `PrintingRow` (`src/lib/ui/card-page.ts`) e `printingRows()` aggiungono il campo `image: string | null`, l'URL
  dell'immagine normale della stampa (lo stesso usato per la carta grande della pagina). La miniatura è
  `smallImage(image)`.
- Il peso della pagina cresce di circa 100 URL: accettabile. La pagina della Forest (la più grande) deve restare
  sotto i 150 KB di HTML (oggi 99 KB).

## 4. Test

- **Unità:** `printingRows()` porta `image`; la logica d'invio comune (sintassi e linguaggio naturale); `keyToAction`
  invariata.
- **Componenti / e2e:**
  - dalla pagina di una carta si scrive nella barra in alto, Invio, si arriva ai risultati con quella query;
  - `/` sulla pagina carta mette il cursore nella barra; Esc lo toglie senza tornare indietro;
  - in home e nei risultati la barra in alto non c'è;
  - a 375 px la lente apre la barra a tutta larghezza e «Annulla» la chiude;
  - la tabella delle stampe ha una miniatura per riga; passando il mouse su una riga compare l'anteprima e
    sparisce uscendo.
- Testi nuovi in `messages/it.json` e `messages/en.json`.

## 5. Lasciato a chi costruisce

Nomi dei componenti e dei messaggi, misure esatte entro quelle indicate, come rendere `SearchBar` compatta, dove
mettere la logica d'invio comune, come riusare il codice dell'anteprima del deck.
