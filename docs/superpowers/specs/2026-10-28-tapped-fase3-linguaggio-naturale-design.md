# Tapped — Fase 3: ricerca in linguaggio naturale

- **Data:** 2026-10-28
- **Stato:** in revisione
- **Base:** fasi 1 e 2 (`2026-10-26-grimorio-fase1-design.md`, `2026-10-27-tapped-fase2-prezzi-design.md`). Qui si
  descrive solo ciò che si aggiunge.

## 1. Obiettivo

Chi non conosce la sintassi può cercare scrivendo una frase, in italiano o in inglese: "creature rosse sotto l'euro che
fanno danno quando entrano", "terre che producono due colori legali in pauper". Claude traduce la frase in una query
della nostra sintassi; la query la esegue il motore della fase 1, come qualsiasi altra.

L'AI non cerca le carte e non inventa risultati: scrive solo la query. I risultati sono sempre quelli veri del motore, e
la query resta visibile e modificabile, così chi la legge impara anche la sintassi.

## 2. Decisioni chiave

| Tema | Decisione |
|---|---|
| Interfaccia | Interruttore **Sintassi / Linguaggio naturale** accanto alla barra di ricerca |
| Risultato | I risultati partono subito; sopra, la query generata (modificabile) e una riga di spiegazione |
| Modello | Si sceglie **misurando**: Claude Opus 5.5, Sonnet 5.5 e Haiku 5.5 sullo stesso set di frasi (§7) |
| Chiamata | Una sola richiesta con output strutturato (JSON con schema fisso), più al massimo un secondo tentativo |
| Frasi impossibili | Nessuna query inventata: un avviso (toast) spiega perché non si può tradurre |
| Limiti | Per IP, tetto di spesa giornaliero, cache delle frasi già tradotte |
| Registro | Le frasi si salvano, senza IP, per migliorare il prompt; la pagina privacy lo dice |
| Senza chiave API | La modalità non compare; il resto del sito non cambia |

## 3. Flusso di una ricerca

1. L'utente attiva **Linguaggio naturale** e scrive la frase. L'interruttore ricorda la scelta nel browser
   (`localStorage`, come la vista dei risultati).
2. Il browser chiama `POST /api/nl` con `{ text, locale }`.
3. Il server:
   1. normalizza la frase (spazi, maiuscole, apostrofi tipografici) e cerca nella **cache** (§5.2): se c'è, risponde
      subito senza chiamare Claude;
   2. controlla **limite per IP** e **tetto giornaliero** (§6); se superati risponde con lo stato relativo;
   3. chiama Claude (§4) e riceve `{ status, query, explanation }`;
   4. se `status` è `ok`, passa la query a `parse` e `compileQuery`. Se c'è un errore o un avviso, fa **un secondo
      tentativo** mandando a Claude l'errore del parser; se fallisce ancora, lo stato diventa `invalid`;
   5. salva la traduzione in cache e la richiesta nel registro (§5.1).
4. Con `ok` il browser apre `/search?q=<query>&ai=<frase>`: la pagina risultati mostra, sopra i risultati, la frase, la
   query generata (cliccabile per modificarla nella barra in modalità sintassi) e la spiegazione, letta dalla cache.
5. Con un altro stato il browser resta dov'è e mostra un **toast**:
   - `unsupported`: la spiegazione di Claude ("La frase chiede un giudizio sulla forza delle carte, che la ricerca non
     può esprimere");
   - `invalid`: "Non sono riuscito a tradurre la frase in una ricerca valida" con la query tentata;
   - `limited` / `budget` / `disabled` / `error`: un messaggio fisso tradotto.

### 3.1 API

`POST /api/nl` — corpo `{ text: string (1–300 caratteri), locale: 'it' | 'en' }`.

| Stato | HTTP | Corpo |
|---|---|---|
| `ok` | 200 | `{ status, query, explanation, cached }` |
| `unsupported` | 200 | `{ status, explanation }` |
| `invalid` | 200 | `{ status, query, error }` |
| `limited` | 429 | `{ status }` con `Retry-After` |
| `budget` | 503 | `{ status }` (tetto giornaliero raggiunto) |
| `disabled` | 404 | `{ status }` (nessuna `ANTHROPIC_API_KEY`) |
| `error` | 502 | `{ status }` (Claude non risponde o rifiuta) |

L'endpoint ha anche il rate limit generale delle API (fase 1). Non è un'API pubblica documentata.

## 4. Chiamata a Claude

- SDK ufficiale `@anthropic-ai/sdk` (nuova dipendenza), lato server soltanto. Chiave in `ANTHROPIC_API_KEY`.
- Modello in `NL_MODEL` (default: quello scelto con l'eval di §7) e sforzo in `NL_EFFORT` (`low` di partenza: il compito
  è breve; l'eval dice se serve di più).
- **Prompt di sistema** in inglese, **generato dal codice**:
  - il ruolo e le regole (rispondere solo con una query della nostra sintassi; non inventare nomi di carte; nomi italiani
    ammessi, il motore li trova; `unsupported` per giudizi soggettivi, consigli di mazzo, richieste fuori da Magic);
  - la guida alla sintassi costruita da `SYNTAX_OPERATORS` e `SYNTAX_RULES` (`src/lib/ui/syntax.ts`) con i testi in
    inglese, più l'elenco completo delle chiavi registrate e i valori ammessi (formati, rarità, `is:`, ordinamenti):
    la guida e il prompt non possono andare fuori sincrono;
  - una trentina di esempi frase → query, in italiano e in inglese, scritti a mano (diversi da quelli dell'eval).

  Il prompt è identico a ogni richiesta e si mette in **cache** (`cache_control`): ogni ricerca paga per intero solo la
  frase e la risposta. Ha una **versione** (hash del testo) salvata con ogni traduzione.
- **Output strutturato** (`output_config.format`, schema JSON):

  ```json
  { "status": "ok" | "unsupported", "query": "string", "explanation": "string" }
  ```

  `explanation` è una riga nella lingua dell'interfaccia (`locale`, passato nel messaggio). Con `unsupported`, `query`
  è vuota.
- **Secondo tentativo:** la conversazione continua con un messaggio utente che riporta l'errore o l'avviso del parser
  ("`pwr>3`: unknown key, did you mean `pow`?"). Mai più di due chiamate per frase.
- **Rifiuti:** `stop_reason: "refusal"` diventa `error`. Con Opus 5.5 o Sonnet 5.5 si attiva il fallback lato server
  (`fallbacks: "default"`), come raccomandato da Anthropic.
- **Timeout** 20 s; nessun retry oltre quelli dell'SDK.
- **Iniezione nel prompt:** la frase è testo dell'utente; l'uscita è vincolata allo schema e la query passa comunque dal
  nostro parser. Il caso peggiore è una ricerca strana, non un'azione: nessun tool, nessun dato privato nel contesto.

## 5. Database

### 5.1 `nl_requests` (registro)

Una riga per ogni frase tradotta (anche dalla cache), **senza IP né altri dati del visitatore**.

| Colonna | Tipo |
|---|---|
| `id` | bigserial |
| `created_at` | timestamptz |
| `text` | text (la frase com'è stata scritta) |
| `locale` | text |
| `status` | text (stati di §3.1) |
| `query` | text, nullable |
| `cached` | boolean |
| `model` | text, nullable |
| `prompt_version` | text, nullable |
| `attempts` | smallint |
| `input_tokens`, `cache_read_tokens`, `cache_write_tokens`, `output_tokens` | integer |
| `cost_usd` | numeric(10,6) (calcolato dai prezzi del modello, tenuti nel codice) |
| `latency_ms` | integer |
| `result_count` | integer, nullable (risultati della query, per trovare traduzioni sospette) |

- Si conservano **180 giorni**; la pulizia gira con il job dei prezzi.
- La spesa del giorno (§6) è la somma di `cost_usd` dalle 00:00 UTC.

### 5.2 `nl_cache`

Chiave `(normalized_text, locale, model, prompt_version)`; valori `status`, `query`, `explanation`, `created_at`,
`hits`. Vale **7 giorni**: dopo, la frase si ritraduce (le carte cambiano, il prompt migliora). Cambiare modello o prompt
invalida la cache da solo, perché sono nella chiave. Si salvano in cache solo `ok` e `unsupported`.

## 6. Limiti e costi

Il credito Anthropic del proprietario è limitato: i valori di partenza sono prudenti e si alzano con l'uso.

- **Per IP:** `NL_RATE_LIMIT_PER_HOUR`, default **10** traduzioni l'ora (le risposte dalla cache non contano). In
  memoria, con lo stesso limitatore della fase 1 (finestra di un'ora).
- **Tetto giornaliero:** `NL_DAILY_BUDGET_USD`, default **1 $**. Raggiunto, `budget` fino alle 00:00 UTC; la ricerca
  normale continua. Il conteggio legge `nl_requests`, quindi vale anche dopo un riavvio.
- **Limite mensile della console Anthropic:** il proprietario imposta anche un tetto di spesa sull'account (console
  Anthropic): è l'ultima rete di sicurezza se il codice sbagliasse i conti.
- **Stima per ricerca** (da confermare con l'eval): Opus 5.5 circa 0,7 centesimi di dollaro, Sonnet 5.5 circa 0,3,
  Haiku 5.5 circa 0,02. Con 1 $ al giorno: circa 140, 330 o 5.000 traduzioni nuove.

## 7. Scelta del modello: l'eval

- **Set:** `tests/nl/phrases.json`, circa 100 frasi (metà in italiano, metà in inglese), ognuna con la query di
  riferimento scritta a mano e una categoria (semplice, combinata, numerica, testo oracle, prezzi, formato, nome
  italiano, impossibile). Le frasi impossibili hanno `unsupported` come risposta attesa.
- **Giudizio per esecuzione, non per testo:** la query generata e quella di riferimento si eseguono sull'indice reale
  (database locale con i dati completi) e si confrontano gli insiemi di carte trovate. Una frase è giusta se gli insiemi
  coincidono; si riporta anche la somiglianza (Jaccard) per vedere gli errori "quasi giusti".
- **Script:** `pnpm nl:eval --model <id> [--effort low] [--limit N]`: stampa precisione per categoria, latenza p50/p95,
  costo totale e per frase, e salva i dettagli in `tests/nl/results/` (non nel repository). Non gira in CI: costa.
- **Costo previsto** di un confronto completo (100 frasi × 3 modelli, con cache del prompt): circa **1 $**. Si parte da
  Haiku (pochi centesimi) e si sale solo se la precisione non basta. Ogni giro si lancia solo con l'approvazione del
  proprietario.
- **Soglia:** si sceglie il modello più economico che indovina almeno il **90%** delle frasi traducibili e il 90% di
  quelle impossibili; a pari precisione, il più veloce.

## 8. Interfaccia

- **Interruttore** accanto alla barra: due pulsanti "Sintassi" / "Linguaggio naturale" (`aria-pressed`). In modalità
  linguaggio naturale la barra non colora la sintassi e non suggerisce chiavi; il segnaposto cambia ("Descrivi le
  carte che cerchi…"). Invio invia la frase.
- **Attesa:** dopo l'invio la barra mostra "Traduco la frase…" e si può annullare; i risultati arrivano con la
  navigazione a `/search`.
- **Pagina risultati con `ai=`:** un riquadro sopra i risultati con la frase, la query (link che la mette nella barra in
  modalità sintassi) e la spiegazione. Se la cache è scaduta, solo frase e query.
- **Toast:** nuovo componente per gli avvisi (§3, punto 5), con `role="status"`, chiusura con Esc o con un pulsante,
  sparisce da solo dopo 8 secondi. Lo usano anche altri messaggi in futuro.
- Testi in italiano e inglese da Paraglide, come sempre.

## 9. Privacy

La pagina privacy aggiunge una sezione **Ricerca in linguaggio naturale**:

- le frasi scritte in questa modalità vengono inviate ad Anthropic (il fornitore del modello Claude) per tradurle in una
  ricerca, con link all'informativa di Anthropic;
- le frasi si conservano per 180 giorni, senza indirizzo IP, per migliorare la traduzione;
- conviene non scrivere dati personali nelle frasi.

## 10. Test

- **Unitari:** normalizzazione delle frasi; costruzione del prompt (contiene ogni chiave registrata, è deterministico,
  cambia versione solo se cambia il testo); calcolo del costo dai token; gestione delle risposte (schema valido,
  `unsupported`, rifiuto, timeout) con un client finto; secondo tentativo con l'errore del parser.
- **Integrazione:** `POST /api/nl` con un traduttore finto: cache (seconda richiesta senza chiamata), limite per IP,
  tetto giornaliero dal registro, `disabled` senza chiave, registro senza IP, pulizia dopo 180 giorni.
- **E2E:** con un traduttore finto (variabile d'ambiente solo nei test): interruttore, frase → risultati con riquadro
  della query, toast per `unsupported`.
- **Eval (§7):** a mano, non in CI.

## 11. Deploy

- Variabili nuove: `ANTHROPIC_API_KEY` (senza, modalità spenta), `NL_MODEL`, `NL_EFFORT`, `NL_RATE_LIMIT_PER_HOUR`,
  `NL_DAILY_BUDGET_USD`, tutte all'`app`.
- `docs/deploy.md`: chiave API dedicata a Tapped, tetto di spesa sull'account Anthropic, come cambiare modello.

## 12. Fuori dalla fase 3

- Conversazione ("ora solo quelle rosse"): ogni frase è indipendente.
- Ricerca vocale.
- Traduzione automatica di ogni ricerca normale non valida (la modalità si sceglie con l'interruttore).
- API pubblica per il linguaggio naturale.

## 13. Rischi aperti

- La precisione reale si conosce solo con l'eval; se nessun modello arriva al 90%, si migliora il prompt (esempi,
  regole) prima di lanciare la funzione.
- Con un credito limitato, un picco di traffico spegne la modalità per la giornata: è voluto, ma va spiegato bene nel
  toast.
- Il costo per ricerca dipende dalla lunghezza del prompt di sistema e dalla quota servita dalla cache: si misura con
  l'eval e poi dal registro.

## 14. Deviazioni accettate in implementazione

Differenze tra questa specifica e il codice (piano, Task 1–13). Dove contrastano con le sezioni sopra, vale questa.

- **Modello (§2, §7, §11):** l'eval ha scelto **Claude Haiku 5.5, effort `low`** (79/86 frasi traducibili, 12/12
  impossibili, circa 0,00008 $ a frase): è il default, quindi la modalità si accende con la sola `ANTHROPIC_API_KEY`;
  `NL_MODEL` serve solo per cambiarlo.
- **Secondo tentativo (§4):** è una nuova richiesta di un solo turno con la query rifiutata e l'errore del parser, non la
  continuazione della conversazione: rimandare una risposta senza i suoi blocchi di ragionamento modificherebbe la
  cronologia, che questi modelli possono rifiutare.
- **Registro (§5.1):** si registrano solo le traduzioni (anche dalla cache); `limited`, `budget` e `disabled` no.
- **IP in memoria (§6, §9):** il limite della modalità ha una finestra di un'ora, quindi l'IP resta in memoria fino a
  un'ora (pulizia ogni 10 minuti); la pagina privacy lo dice.
- **Riquadro (§8):** la spiegazione compare solo se la query dell'URL è ancora quella tradotta; una nuova ricerca con
  la sintassi toglie `ai` dall'URL. In modalità naturale pallini colore e pannello filtri sono nascosti, perché
  scrivono sintassi.
- **Prompt (§4):** oltre a guida ed esempi contiene regole sulla sintassi ricavate dagli errori del primo giro
  dell'eval (tipi con `t:`, "o" tra colori, identità dei comandanti, testo oracle breve, negazione solo se chiesta, nomi
  esatti con `!"…"`).
- **Test e2e (§10):** il traduttore finto sta in `src/lib/server/nl/fake-translator.ts` e si attiva solo con
  `TAPPED_FAKE_TRANSLATOR=1`, che il deploy non imposta mai.
