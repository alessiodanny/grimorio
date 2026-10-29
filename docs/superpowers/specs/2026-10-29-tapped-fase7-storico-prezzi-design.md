# Tapped — Fase 7: storico prezzi sulla pagina carta

- **Data:** 2026-10-29
- **Stato:** decisa in autonomia (roadmap, fase 2, feature 4). Il proprietario ha chiesto di partire dalle funzioni per
  gli utenti; il box delle proposte viene dopo.
- **Base:** fasi 1–6. Qui si descrive solo ciò che si aggiunge.

## 1. Obiettivo

Sulla pagina di una stampa, un **grafico dell'andamento del prezzo** e un **segnale «in salita / in discesa /
stabile» negli ultimi 30 giorni**. È anche la base degli avvisi di prezzo (feature 2): «scende sotto X €» e «scende
del Y%» si calcoleranno sugli stessi dati.

## 2. Decisioni chiave

| Tema | Decisione |
|---|---|
| Dati | Gli storici che il job dei prezzi scrive già dalla fase 2: `cardmarket_price_history` (per prodotto) e `cardtrader_price_history` (per stampa e foil). Nessuna tabella nuova |
| Serie | **Cardmarket trend** (la media che Cardmarket calcola sulle vendite: stabile, adatta a un andamento) e **CardTrader minimo NM** nella lingua della stampa. Il minimo Cardmarket no: è l'annuncio più economico in qualunque lingua e condizione, troppo rumoroso (fase 2, «Minimi fuori scala») |
| Finitura | Normale o foil, a scelta, quando la stampa ha prezzi foil |
| Periodo | 30 giorni, 90 giorni (di partenza), 1 anno |
| Forma | Linea a gradini (il prezzo resta quello finché non cambia: lo storico registra solo i cambiamenti), un solo asse in euro, due serie |
| Tendenza | Trend Cardmarket di oggi contro quello di 30 giorni fa: ±10% o più è salita/discesa, altrimenti stabile. Senza Cardmarket, il minimo CardTrader |
| Storico corto | In produzione lo storico parte dal 2026-10-28: sotto i 7 giorni la tendenza non si mostra, e la pagina dice da quando c'è lo storico |

## 3. Lo storico come serie

Ogni tabella di storico ha una riga per ogni giorno in cui un valore è **cambiato**, più una riga vuota il giorno in
cui un prezzo sparisce (fase 2 §5). Dopo 12 mesi resta una riga a settimana. Quindi:

- il valore in un giorno è quello dell'ultima riga con data uguale o precedente (`valueAt`);
- un valore `null` interrompe la linea fino al cambiamento successivo;
- la serie arriva fino alla data dei prezzi correnti (l'ultimo giro riuscito del job).

Il prodotto Cardmarket della stampa è il suo `cardmarket_id`, come nella tabella dei prezzi della pagina.

## 4. Tendenza (30 giorni)

- `from` = 30 giorni prima della data dei prezzi correnti. Se lo storico comincia dopo `from`, si confronta con il
  primo valore disponibile, purché lo storico copra almeno **7 giorni**; altrimenti nessuna tendenza.
- Variazione = (oggi − allora) / allora. **≥ +10%** in salita, **≤ −10%** in discesa, altrimenti stabile.
- Si mostra con freccia e parole, mai con il solo colore: «In salita: +12% in 30 giorni (trend Cardmarket)».

## 5. Il grafico

- Due serie, colori della palette di riferimento della skill di data visualization, gradini per sfondo scuro
  (blu `#3987e5` per Cardmarket, arancio `#d95926` per CardTrader), validati sullo sfondo della pagina (`#141417`):
  ΔE CVD 26,8, normale 31,8, contrasto ≥ 3:1.
- Linee di 2 px, griglia di un pixel e recessiva, legenda sempre presente (due serie), valore a fine linea quando le due
  etichette non si sovrappongono. Il testo usa i colori del testo, mai quello della serie.
- Mirino verticale che segue il puntatore e si aggancia al giorno più vicino, con un tooltip che mostra data e valore
  di entrambe le serie; con la tastiera, frecce sinistra/destra sul grafico.
- Tabella dei dati (i giorni in cui un prezzo è cambiato) dietro «Mostra i dati», per chi non vede il grafico.
- Disegnato dal server in SVG: senza JavaScript il grafico c'è, mancano solo il mirino e il cambio di periodo.

## 6. Moduli

| Modulo | Cosa fa |
|---|---|
| `src/lib/prices/history.ts` | Puro: `valueAt`, campionamento per giorno, tendenza (§3, §4) |
| `src/lib/server/pages/price-history.ts` | Legge gli storici di una stampa (§3) |
| `src/lib/ui/PriceChart.svelte` | Grafico, controlli, tooltip, tabella (§5) |
| Pagina carta | Sezione «Andamento del prezzo» sopra la tabella dei prezzi (richiesta del proprietario) |

## 7. Fuori ambito

- Riempire lo storico all'indietro da altre fonti (per esempio MTGJSON, 90 giorni): possibile seguito.
- La tendenza nei risultati di ricerca o nelle liste dei deck.
- Gli avvisi (feature 2).
