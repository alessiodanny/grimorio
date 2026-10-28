# File d'esempio della collezione

Export veri, usati dai test dell'import (piano della fase 4, tappa B, Task 1–2). Prima di aggiungerne uno, togli
cartelle, tag, prezzi e date d'acquisto: servono solo carte, set, numeri, quantità, finitura, lingua e condizione.

| File | App | Formato | Provenienza |
|---|---|---|---|
| `moxfield.txt` | Moxfield | Lista di testo `1 Nome (SET) numero`, `*F*` foil (`*E*` etched) | Export del proprietario, 2026-10-28 |
| `archidekt.csv` | Archidekt | CSV **senza intestazione**: `quantità,nome` (nomi con virgole tra virgolette) | Export di un deck del proprietario, 2026-10-28 |
| `deckbox.csv` | Deckbox | CSV `Count,Name,Section` (`main` / `sideboard`) | Export di un deck del proprietario, 2026-10-28 |
| `manabox.csv` | ManaBox | CSV con `Scryfall ID`, `Foil` (`normal`/`foil`), `Condition` (`near_mint`…), `Language` (`en`) | **Scritto a mano** dalle colonne della guida di ManaBox; da verificare |
| `dragonshield.csv` | Dragon Shield | `sep=,`, CSV con `Folder Name`, `Card Name`, `Set Code`, `Card Number`, `Printing`, `Condition` (`NearMint`…), `Language` (`English`) | **Scritto a mano** dalle intestazioni note; da verificare |

Nessun dato personale: solo liste di carte. I due file scritti a mano usano carte delle fixture `mini`. Sui dati completi del 2026-10-28 tutte le righe trovano la carta (Moxfield
anche la stampa esatta: 100/100).

Sono export di deck, che queste app danno senza set né condizione; i loro export di collezione, se ci sono, hanno più
colonne. Senza file veri restano da verificare: ManaBox (app solo mobile; colonne dalla sua guida
<https://manabox.app/guides/collection/import-export/>), Dragon Shield (app di scansione "MTG Card Manager"), e gli
export di collezione di Archidekt e Deckbox.
