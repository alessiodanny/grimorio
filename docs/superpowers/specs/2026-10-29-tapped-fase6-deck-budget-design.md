# Tapped — Fase 6: versione budget di un deck

- **Data:** 2026-10-29
- **Stato:** decisa in autonomia. Il proprietario ha chiesto di progettare e implementare la feature 3 della roadmap
  (`TAPPED ROADMAP.md`, fase 1) «come per l'ottimizzatore», senza domande; le scelte che toccano a lui sono in §12.
- **Base:** fasi 1–5. Qui si descrive solo ciò che si aggiunge.

## 1. Obiettivo

Dato un deck e un tetto di spesa (un budget in euro, oppure «riduci del X%»), Tapped propone **sostituzioni più
economiche che mantengano il piano di gioco**: per ogni carta costosa da una a tre alternative, ognuna con una
motivazione breve («stessa funzione: rimozione · costo di mana +1»). L'utente accetta o rifiuta ogni sostituzione, vede
prezzo prima e dopo e il risparmio, e salva il risultato come **nuovo deck**, sempre legale nel formato scelto.

## 2. Decisioni chiave

| Tema | Decisione |
|---|---|
| Somiglianza | **Locale e deterministica**, sull'indice in memoria: testo delle regole (TF-IDF), funzioni riconosciute nel testo, tipi, costo di mana, popolarità. Nessuna chiamata al modello linguistico (§3) |
| Prezzo di una carta | Minimo Cardmarket della stampa più economica (`priceCm` senza stampa scelta, fase 2 con i minimi fuori scala corretti): lo stesso numero del deck e della collezione |
| Spesa | Solo le copie da **comprare**: per il proprietario con una collezione le copie possedute non costano e non si sostituiscono mai; le terre base non contano mai |
| Cosa non si tocca | Comandanti, maybeboard, terre base, carte senza prezzo, carte possedute (e le copie possedute di quelle in parte) |
| Legalità | Le alternative passano solo se legali nel formato, dentro l'identità di colore, non già nel deck; il deck salvato non ha problemi di legalità che l'originale non aveva (§8) |
| Formato | Quello del deck; se il deck non ne ha, la pagina chiede di sceglierlo prima di proporre |
| Proposta di partenza | Le sostituzioni minime che portano la spesa sotto il tetto, scelte per risparmio rispetto a quanto si allontanano dall'originale (§6) |
| Ingresso | Pulsante «Versione budget» sul deck; pagina `/deck/{id}/budget`, per chiunque veda il deck. Salvare richiede l'accesso |
| Risultato | Nuovo deck privato «{nome} (budget)», con lo stesso formato; l'originale non cambia |

## 3. Cosa si riusa

- **Indice di ricerca** (fase 1): per ogni carta testo delle regole normalizzato e senza testo di richiamo, tipi, costo
  di mana, colori e identità, legalità per formato, mana prodotto, rango EDHREC, stampe con i prezzi (fase 2).
- **Fatti delle carte del deck** (`factsOf`, fase 4) e **legalità** (`checkLegality`, fase 4), sul server e nel
  browser: la pagina controlla il deck risultante mentre l'utente sceglie, il server lo ricontrolla al salvataggio.
- **Collezione** (`ownedCounts`, fase 4 §7.4) e **creazione dei deck** (`createDeck`, con i limiti per utente).
- **Non si riusa il linguaggio naturale** (fase 3). Non è una ricerca semantica: un modello traduce una frase in una
  query. Usarlo qui vorrebbe dire una o più chiamate a pagamento per ogni carta costosa di ogni deck, risposte non
  ripetibili e secondi di attesa. La somiglianza del testo delle regole fatta in casa (§5.2) è gratuita, istantanea e
  ripetibile, e sui dati reali trova le alternative che un giocatore si aspetta (Demonic Tutor → Diabolic Tutor, Mana
  Drain → Counterspell, Watery Grave → altre terre blu-nere). Le motivazioni scritte da un modello restano un'idea
  per dopo (§11).

## 4. Prezzo e spesa

- Prezzo di una carta: `priceCm` della stampa più economica non digitale (`factsOf(card, null)`). Anche se la riga del
  deck ha una stampa scelta, il confronto si fa sulla più economica di entrambe le carte: il risparmio di una stampa
  diversa della stessa carta non è una sostituzione.
- Copie da comprare per carta: le copie in mazzo, comandante e sideboard (maybeboard esclusa), meno quelle possedute
  se chi guarda è il proprietario (come «le carte che mancano», fase 4 §7.4).
- Spesa del deck = Σ prezzo × copie da comprare. Le carte senza prezzo si contano a parte («N carte senza prezzo»).
- Tetto: `budget` in euro, oppure `reduce` in percentuale (1–90) della spesa; di partenza «riduci del 50%».

## 5. Alternative di una carta

### 5.1 Filtri obbligatori

Un'alternativa a una carta X:

- è una carta diversa da X, con una stampa non digitale, non «extra» (token, carte da collezione), non una terra base;
- è **legale** nel formato (`legal`; `restricted` solo se serve una copia);
- ha l'identità di colore dentro quella del deck: dei comandanti nei formati con comandante, altrimenti l'unione delle
  identità delle carte del deck (maybeboard esclusa);
- non è già nel deck (mazzo, comandante, sideboard);
- è dello **stesso genere**: terra con terra; creatura con creatura; istantaneo e stregoneria fra loro; per le altre,
  almeno un tipo principale in comune (artefatto, incantesimo, planeswalker, battaglia);
- costo di mana entro **±2** da quello di X (non per le terre);
- per le terre: produce tutti i colori che X produce dentro l'identità del deck;
- **costa al massimo la metà** di X e fa risparmiare almeno 0,25 € a copia;
- se X ha una funzione riconosciuta (§5.3), ne condivide almeno una.

### 5.2 Punteggio (0–1)

- **Testo** (peso 0,45): coseno fra i vettori TF-IDF del testo delle regole (parole e coppie di parole, il nome della
  carta sostituito da un segnaposto, numeri tenuti). Il vocabolario e i vettori si costruiscono una volta per indice,
  alla prima richiesta, in forma compatta.
- **Funzioni** (0,30): Jaccard fra le funzioni riconosciute di X e dell'alternativa; 1 se nessuna delle due ne ha.
- **Tipi** (0,10): 1 con gli stessi tipi principali, 0,5 altrimenti.
- **Popolarità** (0,15): dal rango EDHREC, `1 − log10(rango) / log10(50.000)` fra 0 e 1; 0 senza rango. Tra due carte
  simili vince quella che si gioca davvero (Counterspell prima di Mana Sculpt per Mana Drain).
- **Costo** (−0,05 per ogni punto di differenza del costo di mana).

Sotto **0,30** un'alternativa non si propone. Per carta si tengono le tre migliori.

### 5.3 Funzioni riconosciute

Espressioni sul testo delle regole in inglese, una lista chiusa e testata: rimozione (distruggi o esilia un
permanente o una creatura bersaglio, danni a una creatura, −X/−X, fai sacrificare), contromagia, pescare, tutor (cerca
nel grimorio una carta che non è una terra), rampa (cerca una terra, terre in più), mana (aggiungi mana, tesori),
spazzare il campo, bersagliare artefatti o incantesimi, rimbalzo, scarto, pedine, guadagno di punti vita,
ricorsione dal cimitero, protezione, potenziamento, segnalini +1/+1, sacrificio, macinare, odio per il cimitero.

### 5.4 Motivazioni

Fino a tre, in codice (la pagina le traduce), in quest'ordine:

- «stesso effetto» se il coseno del testo è almeno 0,8; altrimenti «stessa funzione: …» con le funzioni in comune;
- «stesso costo di mana» o «costo di mana +N/−N»;
- velocità: «stregoneria invece di istantaneo» o il contrario;
- creature: «corpo P/T invece di P/T» se diverso;
- terre: «entra tappata» se l'alternativa entra tappata e X no.

## 6. La proposta per il tetto

1. Carte sostituibili: quelle con almeno un'alternativa e copie da comprare (§4).
2. Per ognuna, la migliore alternativa non già usata da un'altra sostituzione: risparmio `S = (prezzo X − prezzo
   alternativa) × copie da comprare`, distanza `D = 1 − punteggio + 0,05`.
3. Si accettano in ordine di `S / D` decrescente finché la spesa scende sotto il tetto.
4. Pulizia: si tolgono, dalla meno conveniente, le sostituzioni senza le quali si resta comunque sotto il tetto.
5. Se anche con tutte le sostituzioni il tetto non si raggiunge, si propongono tutte e la pagina lo dice.

Le altre carte con alternative restano in pagina, non selezionate, con le loro alternative, sotto «Altre sostituzioni
possibili» (solo quelle da almeno 1 € a copia).

## 7. Pagina

- `/deck/{id}/budget` (`it` ed `en`), per chi vede il deck. Form in GET: tetto (budget o percentuale), formato se il
  deck non ne ha. I parametri stanno nell'indirizzo, quindi la pagina si condivide.
- Riepilogo: spesa prima, spesa con le sostituzioni scelte, risparmio, tetto raggiunto o no; carte senza prezzo.
- Per ogni carta sostituibile: la carta con prezzo e copie da comprare; le alternative con immagine piccola, prezzo e
  motivazioni; una scelta fra «tieni» e le alternative. Le proposte del §6 partono selezionate.
- Il riepilogo e la legalità del deck risultante si aggiornano nel browser a ogni scelta; senza JavaScript il form
  funziona lo stesso (la scelta è un gruppo di radio).
- «Salva come nuovo deck» per chi ha fatto l'accesso; per gli altri l'invito ad accedere.

## 8. Salvataggio e legalità

L'azione `save` riceve il formato e, per ogni carta, l'alternativa scelta. Il server:

1. ricarica il deck (chi guarda deve poterlo vedere) e la collezione del proprietario;
2. controlla ogni alternativa con i filtri del §5.1 (non serve che sia fra le tre proposte: basta che passi i filtri);
3. costruisce le righe nuove: per ogni carta sostituita, le copie da comprare passano all'alternativa (nella stessa
   sezione), le copie possedute restano;
4. calcola la legalità del risultato e la confronta con quella dell'originale: se compare un problema che l'originale
   non aveva, rifiuta il salvataggio e dice quale;
5. crea il deck privato «{nome} (budget)» con lo stesso formato (quello scelto, se l'originale non ne aveva),
   descrizione e copertina; apre il deck nuovo.

Così il deck salvato è legale ogni volta che l'originale lo era, e non peggiora mai.

## 9. Moduli

| Modulo | Cosa fa |
|---|---|
| `src/lib/budget/roles.ts` | Funzioni riconosciute nel testo (§5.3), puro |
| `src/lib/budget/text.ts` | Vocabolario e vettori TF-IDF compatti, coseno, puro |
| `src/lib/budget/similar.ts` | Filtri, punteggio e motivazioni delle alternative di una carta (§5) |
| `src/lib/budget/plan.ts` | Spesa, carte sostituibili e proposta per il tetto (§4, §6), puro |
| `src/lib/server/budget/run.ts` | Dal deck alla pagina: collezione, modello per indice (cache), risultato; salvataggio (§8) |
| `src/routes/deck/[id]/budget/` | Pagina e azione `save` |
| `src/lib/ui/BudgetSwap.svelte` | Una carta con le sue alternative |

## 10. Prestazioni e limiti

- Il modello (vettori, funzioni, prezzi per carta) si costruisce una volta per indice e resta finché l'indice cambia.
- Ogni carta sostituibile scorre le carte candidate con i filtri economici prima del coseno. Obiettivo: risposta sotto
  il secondo per un deck da 100 carte, misurata sui dati reali.
- Nessuna chiamata esterna, nessun dato nuovo nel database.

## 11. Fuori ambito

- Motivazioni scritte da un modello linguistico; somiglianza per «sinergia» con il resto del deck.
- Sostituire i comandanti o cambiare l'identità di colore.
- Prezzi CardTrader o il carrello dell'ottimizzatore nel tetto: si usa un solo prezzo, Cardmarket.
- Stampe più economiche della stessa carta.

## 12. Da confermare con il proprietario

- Il prezzo di riferimento è il minimo Cardmarket della stampa più economica: è il numero più basso e più disponibile,
  ma in pratica la spesa reale sarà un po' più alta.
- Pesi e soglie della somiglianza (§5.2) sono tarati a mano su carte note: vanno rivisti con l'uso.
- Il rango EDHREC misura la popolarità nel Commander; negli altri formati è solo un'indicazione.

## 13. Deviazioni dall'implementazione

- **Motivazione in più per le terre:** «stessi colori di mana», sempre vera per i filtri del §5.1, così anche una
  terra senza altre differenze ha una motivazione.
- **«Entra tappata»** non vale per le terre che entrano tappate solo a una condizione («unless», «If you don't»): le
  shockland e le checkland contano come terre che entrano stappate.
- **Fetchland:** nominano i tipi di terra base («a Swamp or Forest card») invece della parola «land»; contano come
  rampa, non come tutor.
- **Scarto:** riconosce anche «That player discards» (Thoughtseize, Duress).
- **Prestazioni:** il coseno del testo si calcola solo per le carte che, anche con lo stesso identico testo,
  entrerebbero fra le prime tre. Sul caso peggiore misurato (99 carte costose a cinque colori) la pagina passa da
  873 a 537 ms sul Mac di sviluppo; sul server Arm va misurata dopo il deploy.

