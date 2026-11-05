# Tapped — Fase 10, parte H: riconoscimento delle carte da foto

- **Data:** 2026-11-05
- **Stato:** concordata con il proprietario (brainstorming del 2026-11-05). Le scelte segnate *(nostra scelta)* sono
  state proposte e non contestate; le altre vengono dal proprietario.
- **Base:** fasi 1–9 e le parti A–G della fase 10
  (`2026-11-05-tapped-fase10-macro-aggiornamento-design.md`). Esce con lo stesso rilascio unico.

## 1. Obiettivo e perché

Il proprietario voleva sapere quanto valeva una carta che aveva in mano. Il suo scanner **non la riconosceva**: era
una carta inglese **nuova**. Ci metteva troppo e il risultato non si capiva.

Il caso d'uso principale è **a raffica**: un mazzetto di carte, per esempio appena aperto da una busta, da riconoscere
una dopo l'altra, vederne il prezzo e **aggiungerle alla collezione o a un deck**.

**Successo:**
- una carta inglese uscita ieri si riconosce, perché il nostro indice si aggiorna ogni notte da Scryfall;
- tra lo scatto e la riga nell'elenco passano pochi secondi, e intanto si scatta la carta successiva;
- alla fine si conferma tutto il mazzetto con un tocco.

**Non obiettivi:** scatto automatico; riconoscimento senza rete; carte non Magic; stima della condizione dalla foto;
riconoscimento di più carte nella stessa foto.

**Da evitare (fallimento anche se "funziona"):**
- una carta inventata o la stampa sbagliata data per certa;
- aspettare ogni riconoscimento prima di poter scattare di nuovo;
- spese di Anthropic fuori controllo;
- foto salvate o usate per altro.

## 2. Come funziona il riconoscimento

Il modello **legge**, il nostro database **decide** *(nostra scelta, spiegata al proprietario)*.

1. **Nel browser.** La foto si rimpicciolisce (lato lungo intorno a 1.000 px, JPEG) e perde i metadati (EXIF,
   posizione). Poi va al **nostro** server, mai direttamente a un servizio esterno. La chiave di Anthropic resta sul
   server.
2. **Lettura.** Il server manda la foto a **Claude Haiku 5.5**, lo stesso modello della ricerca in linguaggio naturale
   (fase 3), con un'istruzione fissa: leggi **nome, sigla del set, numero di collezione, lingua**, e dimmi se la carta
   **sembra foil**. La risposta è in un formato fisso (JSON), con un campo per «non leggibile». Il modello non riceve
   prezzi né dati del database.
3. **Scelta nel nostro indice** (lo stesso della ricerca):
   - **sigla + numero + lingua** trovano una stampa **e** il nome letto corrisponde al suo nome (inglese o stampato,
     per esempio in italiano), con tolleranza agli errori di lettura: la riga è **riconosciuta**;
   - riga in basso assente o illeggibile, o stampa non trovata: si cerca per **nome**, con la stessa tolleranza. Se il
     nome trova una carta con una sola stampa nella lingua letta, la riga è riconosciuta. Altrimenti è **incerta** e
     propone **fino a 3 stampe**, le più probabili prima (lingua letta, sigla letta anche se parziale, stampe più
     recenti);
   - niente di convincente: la riga è **non riconosciuta**.
   - **Lingua senza stampa propria in Scryfall** (succede spesso con l'italiano): vale la regola della fase 4. Si usa
     la stampa con la stessa sigla e lo stesso numero, e la lingua letta si tiene a parte (`collection_items.lang`).
     La riga è riconosciuta se il nome letto corrisponde al nome inglese o a quello stampato di un'altra stampa della
     stessa carta in quella lingua *(nostra scelta)*.
4. **Prezzo.** Il **trend Cardmarket** della stampa, nella finitura della riga: la stessa misura del valore della
   collezione (parte C), così il totale del mazzetto torna con l'aumento del valore della collezione dopo «Aggiungi
   alla collezione» *(nostra scelta)*.

Il modello non può inventare una carta: se legge male, l'indice non trova la corrispondenza e la riga lo dice.

**Carte vecchie.** Le carte senza la riga con sigla e numero in basso, cioè prima del 2014 circa, passano dal nome.
Saranno più spesso incerte, e la pagina lo dice.

## 3. La pagina «Scansiona»

| Tema | Decisione |
|---|---|
| Dove | `/scan`, dal menu dell'utente e dalla pagina della collezione |
| Chi | Serve un account *(nostra scelta: ogni foto costa e così si evitano abusi)*. Senza account la pagina spiega e porta al login |
| Telefono | Fotocamera dentro la pagina (`getUserMedia`, fotocamera posteriore), con una cornice a forma di carta come guida. Pulsante grande **«Scatta»** *(nostra scelta: niente scatto automatico)* |
| Senza fotocamera o permesso negato | Si caricano foto dal dispositivo, anche più di una insieme. È anche il modo del computer |
| Raffica | Ogni scatto parte subito e si può scattare di nuovo senza aspettare. Al massimo 3 letture insieme; le altre aspettano in coda, in ordine |
| Elenco | Sotto la fotocamera, l'ultima in alto. Ogni riga: miniatura della stampa trovata, nome, set e numero, lingua, interruttore **foil** (parte da quello che ha visto il modello), quantità, prezzo, stato |
| Stati | **In lettura**; **riconosciuta**; **incerta** (le stampe proposte, si sceglie con un tocco); **non riconosciuta** (campo di ricerca per nome, come quello dell'editor del deck); **errore** (riprova) |
| Doppioni | La stessa stampa e finitura scattata di nuovo aumenta la quantità della riga che c'è già |
| Correzioni | Ogni riga si può cambiare (altra stampa, foil, quantità) o togliere |
| Totale | In cima: numero di carte e valore del mazzetto |
| Fine | **«Aggiungi alla collezione»**: condizione Near Mint, modificabile riga per riga. Oppure **«Aggiungi a un deck»**: si sceglie il deck, le carte vanno nel main. Le righe in lettura, incerte o non riconosciute vanno sistemate prima, oppure si escludono con un avviso |
| Verso un deck | Il deck tiene una riga per carta, senza finitura (`deck_cards`): le copie della stessa carta si sommano, e il foil non passa (la pagina lo dice). Se la carta è già nel deck resta la stampa che c'era, altrimenti si usa la prima scansionata. Le regole del formato non bloccano l'aggiunta: gli avvisi di legalità del deck ci sono già. Una casella **«Aggiungi anche alla collezione»**, attiva all'inizio, perché chi scansiona carte vere le possiede *(nostra scelta)* |
| Pagina chiusa per sbaglio | L'elenco resta salvato **nel browser** finché non si conferma o si svuota *(nostra scelta)*. Le foto no: restano solo i risultati |
| Accessibilità | Ogni stato si dice anche a parole, non solo col colore. Lo stato di ogni nuova riga si annuncia ai lettori di schermo senza interrompere |

## 4. Costi, limiti, privacy

- **Costo stimato:** una foto di circa 1.000 px è intorno a 2.000 token. Ai prezzi di `src/lib/server/nl/config.ts`
  (Haiku 5.5, 0,1 $ per milione in ingresso) fanno **circa 0,03 centesimi a foto**: 300 foto, circa 0,10 $.
- **Budget giornaliero a parte**, come la fase 3: variabile d'ambiente (per esempio `SCAN_DAILY_BUDGET_USD`, valore
  predefinito **1 $**). Raggiunto il budget, la scansione si ferma fino a mezzanotte UTC e la pagina lo dice. Le
  spese si registrano come quelle della ricerca in linguaggio naturale.
- **Limite per persona:** 300 foto al giorno *(nostra scelta)*.
- **Senza `ANTHROPIC_API_KEY`** la pagina dice che la scansione non è disponibile.
- **Foto:** non si salvano, né sul server né nei log. Arrivano ad Anthropic solo per la lettura. La pagina della
  privacy lo dice.
- **Modello configurabile** come nella fase 3 (per esempio `SCAN_MODEL`), solo tra quelli con un prezzo noto.

## 5. Verifica della precisione (blocca l'uscita)

Come per la fase 3 (`scripts/nl-eval.ts`), un comando che spende credito su richiesta legge una **raccolta di foto vere
con la risposta giusta** e misura i risultati.

**Raccolta.** Almeno 80 foto, scattate col telefono come le farebbe una persona:
- carte nuove e vecchie, inglesi e italiane, foil;
- luce scarsa, foto storte, sfondi diversi.

Le foto della raccolta stanno fuori dal repository, o sono foto senza niente di personale.

**Chi le fa.** Il proprietario scatta le foto con le sue carte (decisione del proprietario) e le mette in una cartella
sul suo computer, fuori dal repository. Chi costruisce guarda ogni foto e scrive la risposta giusta (sigla, numero,
lingua, foil) in un file accanto alle foto. Il proprietario controlla quell'elenco prima della misura.

| Misura | Soglia |
|---|---|
| Carte dal 2014 in poi: stampa esatta riconosciuta | ≥ 90% |
| Tutte: carta giusta (nome) tra riconosciute e incerte | ≥ 95% |
| Stampa sbagliata data per **riconosciuta** | ≤ 2% |
| Tempo dallo scatto alla riga, mediana | ≤ 3 secondi |

**Quando.** La verifica si fa **per prima**, prima della pagina: il comando di lettura e la scelta nell'indice
bastano per misurarla. Se le soglie non tengono, il lavoro sulla pagina non si spreca *(nostra scelta)*. Una foto
conta «stampa esatta» anche quando la lingua letta non ha una stampa propria e si usa la regola della fase 4 (§2).

Sotto soglia la parte H non esce, e si torna dal proprietario con i numeri: si può provare un modello più capace (costo
più alto) o un'altra strada.

## 6. Test

- Scelta nell'indice: stampa esatta con sigla, numero e lingua; nome che non coincide → non riconosciuta; errori di
  lettura tollerati; nome con più stampe → incerta con al massimo 3 proposte nell'ordine giusto; nome in italiano.
- Risposta del modello malformata o «non leggibile» → non riconosciuta, mai un errore della pagina.
- Budget raggiunto, limite per persona, nessuna chiave.
- Raffica: tre letture insieme, coda in ordine, doppioni che aumentano la quantità.
- Elenco salvato nel browser e ritrovato; conferma verso la collezione e verso un deck.
- Nessuna foto nei log.

## 7. Lasciato a chi costruisce

Istruzione esatta per il modello e formato della risposta; come tollerare gli errori di lettura; ritaglio della foto
sulla carta (facoltativo); misure della cornice; come la pagina scambia le foto con il server; dove sta la raccolta di
foto per la verifica.

## 8. Fuori ambito

Scatto automatico; più carte in una foto; condizione stimata dalla foto; uso senza rete; salvare le foto; riconoscere
carte che non sono nel nostro indice (token, carte non Magic).
