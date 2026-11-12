# Tapped — Fase 11: numeri d'uso

- **Data:** 2026-11-12
- **Stato:** proposta al proprietario («conteggi giornalieri aggregati, niente cookie, niente IP, niente dati per
  persona») e accettata. I dettagli sono decisi in autonomia.
- **Base:** fasi 1–10. Qui si descrive solo ciò che si aggiunge.

## 1. Obiettivo

Il proprietario non sa se qualcuno visita Tapped né quali funzioni si usano. Una pagina riservata, **«Numeri del
sito»**, mostra per giorno le pagine viste per sezione e le azioni principali, così si decide dove investire con i
numeri e non a sensazione.

## 2. Decisioni chiave

| Tema | Decisione |
|---|---|
| Cosa si conta | Pagine viste per **sezione** e per giorno, le ricerche, le ottimizzazioni d'acquisto. Nient'altro |
| Cosa non si salva | Nessun cookie, nessun IP, nessun identificativo, nessun percorso completo, nessun referrer: solo `(giorno, metrica, numero)` |
| Bot | Le richieste con un user agent da bot (crawler, anteprime dei link, strumenti) non contano come pagine viste: finiscono in un'unica metrica `bots` |
| Azioni già registrate | Iscrizioni, deck creati, ricerche in linguaggio naturale, foto scansionate, proposte, dispositivi iscritti alle push: si contano dalle tabelle che le hanno già, per giorno di creazione, senza contatori nuovi |
| Scrittura | In memoria, scaricata nel database ogni minuto e allo spegnimento del server: nessuna scrittura per richiesta. Se l'app cade si perde al massimo un minuto |
| Pagina | `/admin/stats`, come `/admin/feedback`: 404 per chi non è in `ADMIN_ACCOUNTS`. Link dalla pagina Account e dalla pagina delle proposte |
| Privacy | La pagina privacy diceva «non raccogliamo statistiche sulle visite»: diventa «contiamo solo quante pagine vengono viste ogni giorno, per sezione, senza sapere chi le guarda», con una sezione che lo spiega |

## 3. Dati

Tabella `usage_daily`: `date` (date), `metric` (text), `count` (integer), chiave `(date, metric)`. Le metriche:

- `page:<sezione>`: `home`, `search`, `card`, `sets`, `syntax`, `deck`, `decks`, `budget`, `collection`, `buy`,
  `trial` (mano di prova), `wishlist`, `scan`, `notifications`, `feedback`, `account`, `privacy`, `other`;
- `search`: una ricerca dalla barra (pagina dei risultati con una query);
- `buy`: un'ottimizzazione d'acquisto;
- `bots`: le richieste di pagina dei bot.

Una pagina vista è una richiesta GET di una pagina (risposta HTML, o i dati di una navigazione nel browser) andata a
buon fine. Le API, le pagine riservate, l'accesso, la sitemap e i file non contano.

## 4. La pagina riservata

- In alto, per gli ultimi 7 e 30 giorni: pagine viste, iscrizioni, deck creati, ricerche (barra e linguaggio
  naturale), ottimizzazioni, foto scansionate, proposte, dispositivi iscritti alle push.
- Un grafico a colonne delle pagine viste per giorno (30 o 90 giorni), con il valore al passaggio del mouse e la
  stessa serie in tabella.
- Le sezioni, dalla più vista, con i totali a 7 e 30 giorni; le richieste dei bot a parte.

## 5. Moduli

| Modulo | Cosa fa |
|---|---|
| `src/lib/server/usage/counter.ts` | Contatore in memoria con scarico periodico; sezione di una route; riconoscimento dei bot |
| `src/lib/server/usage/repo.ts` | Scrittura cumulativa in `usage_daily`, numeri per la pagina |
| `src/lib/server/usage/handle.ts` | Il passo di `handle` che conta le pagine viste |
| `src/routes/admin/stats/` | La pagina riservata |

## 6. Fuori ambito

- Visitatori unici, provenienza, durata delle visite, percorsi: richiederebbero di riconoscere le persone.
- Grafici per sezione nel tempo; esportazione dei numeri.
