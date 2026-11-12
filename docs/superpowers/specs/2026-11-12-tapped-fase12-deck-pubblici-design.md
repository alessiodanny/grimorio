# Tapped — Fase 12: deck pubblici condivisibili

- **Data:** 2026-11-12
- **Stato:** proposta al proprietario (roadmap, fase 2, punto 6: «link ai mazzi con anteprima social curata, mazzi
  pubblici con tag per formato e strategia») e accettata. I dettagli sono decisi in autonomia.
- **Base:** fasi 1–11. Qui si descrive solo ciò che si aggiunge.

## 1. Obiettivo

Far girare Tapped attraverso i deck. Chi crea un deck lo rende pubblico, gli dà fino a tre tag di strategia e lo
condivide: il link incollato in WhatsApp, Telegram, Discord o Reddit mostra un'**immagine curata** (copertina, nome,
formato, colori, curva di mana, prezzo). Chi arriva trova la pagina **«Deck della community»** con tutti i deck
pubblici, filtrabili per formato, strategia e colori.

## 2. Decisioni chiave

| Tema | Decisione |
|---|---|
| Pagina | `/community`, pubblica e indicizzabile: i deck pubblici con almeno una carta nel mazzo, 24 per pagina |
| Filtri | Formato, tag, colori (l'identità del deck contiene tutti quelli scelti), prezzo massimo; ordine: aggiornati di recente (di partenza), meno cari |
| Tag | Lista chiusa di strategie, fino a 3 per deck, scelti dall'autore nell'editor: aggro, midrange, control, combo, tempo, ramp, tribale, pedine, aristocratici, voltron, spell, reanimator, burn, mill, stax, budget |
| Anteprima social | PNG 1200×630 generato al volo per i soli deck pubblici (`/deck/{id}/og.png`); un deck privato risponde 404 come la sua pagina |
| Come si disegna | `satori` trasforma il layout in SVG con il testo già in tracciati (nessun font sul server), `@resvg/resvg-wasm` lo trasforma in PNG. WebAssembly e non codice nativo: le dipendenze di produzione si installano sull'architettura della build (amd64) e girano su Arm |
| Font | Inter (licenza OFL), due pesi, in `static/fonts`; il server li legge dal proprio sito con il `fetch` della richiesta, uguale in sviluppo e in produzione |
| Cache | L'immagine dipende dall'ultima modifica del deck: `ETag` su `updated_at`, `cache-control` pubblico di un giorno; in memoria le ultime 50 |
| Condividi | Il pulsante «Condividi» del deck usa la condivisione del telefono quando c'è, altrimenti copia il link |
| Navigazione | «Deck» nella barra in alto porta a `/community`; la home mostra gli ultimi 6 deck pubblici |

## 3. Dati

- `decks.tags`: `text[]`, default vuoto, al più 3 valori della lista del §2 (vincolo nel database).
- `cleanDeckInput` accetta `tags` (lista, senza doppioni, solo valori noti); l'API dei deck e l'export dell'account li
  includono.

## 4. La pagina `/community`

- Per ogni deck: copertina (`art_crop`), nome, autore (nome visibile), formato, tag, colori dell'identità, numero di
  carte, prezzo Cardmarket, data dell'ultima modifica.
- I filtri sono un form in GET: l'indirizzo si condivide. Prezzo e colori si calcolano con l'indice in memoria, come
  nelle pagine dei deck.
- Con l'indice in caricamento la pagina lo dice, come le altre.

## 5. L'anteprima

- A sinistra la copertina del deck, ritagliata; a destra il nome, «Deck {formato} di {autore}», i pallini dei colori,
  numero di carte e prezzo, la curva di mana (colonne fino a 7+), il marchio di Tapped.
- `og:image` (con larghezza e altezza) e `twitter:card = summary_large_image` sulla pagina del deck pubblico; titolo
  e descrizione restano quelli della pagina.
- Se la copertina non si scarica, l'immagine esce lo stesso con uno sfondo pieno.

## 6. Moduli

| Modulo | Cosa fa |
|---|---|
| `src/lib/deck/tags.ts` | La lista dei tag, puro |
| `src/lib/server/pages/community.ts` | Lettura e filtri dei deck pubblici |
| `src/lib/server/og/deck-image.ts` | Layout, satori, resvg, cache |
| `src/routes/community/` | La pagina |
| `src/routes/deck/[id]/og.png/+server.ts` | L'immagine |

## 7. Fuori ambito

- Voti, commenti, «mi piace», deck in evidenza scelti a mano.
- Anteprime per collezioni, ricerche o carte (le carte usano già l'immagine di Scryfall).
- Ordinamento per popolarità: richiederebbe di contare le visite dei singoli deck.

## 8. Deviazioni dall'implementazione

- **JPEG invece di PNG** (`/deck/{id}/og.jpg`): con la copertina il PNG pesava circa 570 KB, al limite di quello che
  WhatsApp accetta per le anteprime grandi. `jpeg-js` (solo JavaScript) lo porta a circa 100 KB.
- **User agent verso Scryfall:** le immagini delle copertine si scaricano con `Tapped/1.0 (+https://tappedmtg.com)`;
  Scryfall rifiuta quello predefinito delle librerie HTTP.
- **Versione nell'indirizzo dell'immagine** (`?v=` con l'ultima modifica del deck): WhatsApp e Telegram tengono in
  cache l'anteprima per indirizzo, così un deck cambiato ne mostra una nuova.
- **Font:** i file `woff` di `@fontsource/inter` (latin, 400 e 700) copiati in `static/fonts` con la licenza OFL.
- **Home:** gli ultimi 3 deck pubblici, non 6: una riga sola.
- **`/community` nella sitemap** dentro `decks.xml`, che esiste solo quando c'è almeno un deck pubblico.

