# Tapped fase 9 — Piano di implementazione: ricerca nella barra in alto e immagini nelle stampe

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** una barra di ricerca compatta nella barra in alto di ogni pagina (tranne home e risultati) e, nella tabella
delle stampe della pagina carta, una miniatura per riga più l'anteprima grande al passaggio del mouse.

**Architecture:** la barra in alto è un nuovo componente `NavSearch` nel layout che usa `SearchBar` in una variante
compatta e la stessa logica d'invio della home (`goToSearch` per la sintassi, `NlSearch` per le frasi). Le immagini
delle stampe viaggiano come un campo `image` in più nelle righe di `printingRows()`; il calcolo della posizione
dell'anteprima, oggi dentro `DeckList`, diventa una funzione pura condivisa da deck e pagina carta.

**Tech Stack:** quello delle fasi precedenti (SvelteKit, Svelte 5, Tailwind 4, Paraglide, Vitest, Playwright);
nessuna dipendenza nuova.

**Spec:** `docs/superpowers/specs/2026-11-04-tapped-fase9-ricerca-navbar-anteprima-stampe-design.md`. Dove la
specifica fissa un valore, vale la specifica.

## Global Constraints

- Ogni testo visibile in italiano e inglese (`messages/it.json`, `messages/en.json`).
- Nessuna dipendenza nuova, nessun dato nuovo nel database, nessuna chiamata esterna nuova lato server.
- La barra grande di home e risultati non cambia aspetto né comportamento.
- La pagina carta resta sotto le 100 righe di stampe (fase 1) e sotto i 150 KB di HTML per la Forest.
- `pnpm test`, `pnpm test:int`, `pnpm check`, `pnpm lint` e `pnpm test:e2e` verdi alla fine di ogni task.
- TDD per la logica pura.

## Review Focus

1. **Due campi di ricerca nella collezione e nell'editor del deck.** La barra in alto ha un nome accessibile diverso
   («Cerca una carta» / «Search for a card») da quello della barra della pagina («Cerca carte»): i test esistenti di
   collezione e deck devono continuare a trovare il campo della pagina, e `/` deve portare alla barra in alto.
   Test: Task 3, passo 1 (`collection.spec.ts`).
2. **Esc sulla pagina carta arrivando dai risultati.** Con il cursore nella barra in alto, Esc toglie solo il cursore;
   un secondo Esc torna ai risultati. Test: Task 3, passo 1.
3. **Query lunga o con errori nella barra compatta.** Il livello colorato deve restare allineato al testo (stessi
   padding e corpo dell'input) e i messaggi d'errore non devono allungare la barra in alto. Test: Task 3, passo 1.
4. **Anteprima vicino al fondo dello schermo.** Si apre verso l'alto e non esce dallo schermo; sparisce scorrendo.
   Test: Task 1, passo 1 (`previewTop`).
5. **Testo lasciato a metà nella barra in alto.** Cambiando pagina senza inviare, la barra si svuota e una
   traduzione in corso si annulla. Test: Task 3, passo 1.

---

### Task 1: Immagini nella tabella delle stampe

**Files:**
- Modify: `src/lib/ui/card-page.ts` (`PrintingRow`, `printingRows`)
- Create: `src/lib/ui/hover-preview.ts`
- Modify: `src/lib/ui/DeckList.svelte` (usa `hover-preview.ts`)
- Modify: `src/routes/card/[set]/[number]/[[lang]]/+page.svelte` (colonna miniatura, anteprima)
- Modify: `messages/it.json`, `messages/en.json` solo se serve un testo nuovo (intestazione della colonna: vuota e
  `sr-only`, per esempio «Immagine» / «Image»)
- Test: `tests/unit/ui/card-page.test.ts`, `tests/unit/ui/hover-preview.test.ts`, `tests/e2e/search.spec.ts`

**Interfaces:**
- Consumes: `smallImage(normal: string): string` da `src/lib/ui/results.ts`; `ImageRef` da `src/lib/query/types.ts`
  (`{ normal: string; back?: string … }`); le stampe di `getCardByPrinting()` hanno `image: ImageRef | null`.
- Produces:
  - `PrintingRow` con il campo nuovo `image: string | null` (URL dell'immagine normale del fronte).
  - `type PrintingSource = Omit<PrintingRow, 'image'> & { image: ImageRef | null }` e
    `printingRows(printings: readonly PrintingSource[], currentId: string, limit?: number)`.
  - `src/lib/ui/hover-preview.ts`:
    `export const PREVIEW = { width: 144, height: 201, margin: 8 } as const;`
    `export function previewTop(anchor: { top: number; bottom: number }, viewportHeight: number): number`.

- [ ] **Passo 1: test che falliscono**

  In `tests/unit/ui/card-page.test.ts`:
  - la funzione `row(i)` dei test esistenti aggiunge `image: { normal: \`https://cards.scryfall.io/normal/front/${i}.jpg\` }`;
    una riga (per esempio `i = 3`) ha `image: null`;
  - `it('keeps only the fields the table uses')`: l'elenco ordinato delle chiavi aggiunge `'image'`;
  - nuovo `it('carries the normal front image URL, or null')`: `rows.find(r => r.id === 'p0').image` è
    `'https://cards.scryfall.io/normal/front/0.jpg'`; quella con `image: null` dà `null`; una sorgente con
    `image: { normal: 'n.jpg', back: 'b.jpg' }` dà `'n.jpg'`.

  Nuovo `tests/unit/ui/hover-preview.test.ts`:
  - `previewTop({ top: 100, bottom: 130 }, 800)` è `100` (si apre in giù);
  - `previewTop({ top: 700, bottom: 730 }, 800)` è `730 - 201 = 529` (in su: 700 + 201 + 8 > 800);
  - `previewTop({ top: 591, bottom: 621 }, 800)` è `591` (591 + 201 + 8 = 800: ci sta ancora);
  - `previewTop({ top: 20, bottom: 60 }, 150)` è `8` (lo schermo è più basso dell'anteprima: mai sopra il margine).

- [ ] **Passo 2: verificare che falliscano**

  Run: `pnpm test -- tests/unit/ui/card-page.test.ts tests/unit/ui/hover-preview.test.ts`
  Expected: FAIL (`image` mancante, modulo `hover-preview.ts` inesistente).

- [ ] **Passo 3: implementare**
  - `card-page.ts`: `PrintingRow.image`, `PrintingSource`, `printingRows` che mappa `image: p.image?.normal ?? null`.
    Il caricatore della pagina (`+page.server.ts`) non cambia: passa già le stampe di `getCardByPrinting`.
  - `hover-preview.ts`: `previewTop` = `anchor.top` se `anchor.top + PREVIEW.height + PREVIEW.margin <= viewportHeight`,
    altrimenti `Math.max(PREVIEW.margin, anchor.bottom - PREVIEW.height)`.
  - `DeckList.svelte`: sostituire `PREVIEW` e il calcolo locale con `PREVIEW`/`previewTop` importati; il resto (solo
    mouse, `left: row.left + 40`, sparisce allo scroll) resta com'è.

- [ ] **Passo 4: verificare che passino**

  Run: `pnpm test -- tests/unit/ui/card-page.test.ts tests/unit/ui/hover-preview.test.ts`
  Expected: PASS.

- [ ] **Passo 5: tabella delle stampe (pagina carta)**
  - Nuova prima colonna: intestazione vuota per la vista e con testo `sr-only`; nella cella una `<img>` con
    `src={smallImage(p.image)}`, `alt=""`, `loading="lazy"`, `width="30" height="42"`, angoli arrotondati come le
    carte (`rounded-[4.5%]` come `DeckList`). Con `p.image === null` un `<span>` vuoto delle stesse dimensioni con
    il bordo del tema (`border-border`).
  - Anteprima: un solo `<img>` fisso fuori dalla tabella (come `DeckList`: `pointer-events-none fixed z-10 w-36`,
    `alt=""`, `src` = `smallImage(image)`), con stato `{ src, top, left } | null`.
    - Mouse: `onpointerenter` sulla `<tr>` (solo `pointerType === 'mouse'` e immagine presente) calcola
      `top = previewTop(rect della riga, innerHeight)` e `left = right della cella della miniatura + PREVIEW.margin`;
      `onpointerleave` la toglie.
    - Tastiera: `onfocusin` / `onfocusout` sulla `<tr>` fanno lo stesso (il focus arriva sul link del set).
    - `<svelte:window onscroll={…}>` la toglie.
  - La riga corrente resta `bg-accent-ink`; il link «tutte le stampe» non cambia.

- [ ] **Passo 6: test e2e**

  In `tests/e2e/search.spec.ts`, nuovo
  `test('la tabella delle stampe ha una miniatura per riga e l’anteprima al passaggio del mouse', …)`:
  - `open(page, '/it/card/fdc/163')`;
  - `const section = page.getByRole('region', { name: 'Stampe' })` (la `section` con `aria-labelledby`
    `printings-heading`) e le righe del suo `tbody`: almeno 2, e ognuna contiene una `img` con `src` che contiene
    `/small/`, oppure il segnaposto;
  - `hover` sulla seconda riga → è visibile una `img` fissa con `src` che contiene `/small/` fuori dalla tabella;
  - `page.mouse.move(0, 0)` → l'anteprima non c'è più;
  - `focus` sul link del set della seconda riga → l'anteprima c'è; `blur` → non c'è.

  Run: `pnpm test:e2e -- tests/e2e/search.spec.ts`
  Expected: PASS (compresi i test esistenti del deck, che usano ancora l'anteprima di `DeckList`).

- [ ] **Passo 7: peso della pagina**

  Se nel database locale c'è l'import completo (fase 1, `node worker/import.ts`): con il server avviato,
  `curl -s http://localhost:5173/it/card/<set>/<numero di una Forest> | wc -c` sotto `153600`. Senza l'import
  completo, annotare nel rapporto che il controllo è da fare sul VPS.

- [ ] **Passo 8: verifiche e commit**

  Run: `pnpm test && pnpm check && pnpm lint`
  Expected: tutto verde.

  ```bash
  git add src/lib/ui/card-page.ts src/lib/ui/hover-preview.ts src/lib/ui/DeckList.svelte \
    "src/routes/card/[set]/[number]/[[lang]]/+page.svelte" messages tests
  git commit -m "feat(card): miniature e anteprima nella tabella delle stampe"
  ```

---

### Task 2: `SearchBar` compatta e invio condiviso

**Files:**
- Modify: `src/lib/ui/SearchBar.svelte`
- Create: `src/lib/ui/go-search.ts`
- Modify: `src/routes/+page.svelte` (usa `goToSearch`)
- Test: `tests/e2e/search.spec.ts` (i test esistenti della home devono restare verdi)

**Interfaces:**
- Consumes: `searchPath(q: string): string` da `src/lib/ui/syntax.ts`; `localized` da `src/lib/ui/localized.ts`;
  `resolve` da `$app/paths`; `goto` da `$app/navigation`.
- Produces:
  - `src/lib/ui/go-search.ts`: `export function goToSearch(q: string): Promise<void>` — pagina dei risultati di `q`
    (o `/search` se vuota), localizzata. È esattamente la `submit` di oggi della home.
  - `SearchBar` con tre prop nuove, tutte opzionali e con i valori di oggi come predefiniti:
    - `compact?: boolean` (predefinito `false`);
    - `label?: string` (predefinito: `m.nl_label()` / `m.search_label()` come oggi);
    - `placeholder?: string` (predefinito: `m.nl_placeholder()` / `m.search_placeholder()` come oggi);
  - e un metodo esportato `focus(): void` (mette il cursore nell'input), usato da `NavSearch` nel Task 3.

- [ ] **Passo 1: `goToSearch` e home**

  Creare `go-search.ts` e far usare alla home `goToSearch` al posto della sua `submit`. Nessun cambiamento visibile.

- [ ] **Passo 2: variante compatta di `SearchBar`**

  Con `compact`:
  - contenitore `rounded-lg`, input e livello colorato `h-8`, `px-2.5 py-1.5`, `text-sm leading-5`: **le stesse
    classi di padding, corpo e interlinea su input e livello colorato**, altrimenti i colori non stanno sotto il
    testo;
  - elenco dei suggerimenti come oggi (assoluto sotto la barra), `z-20`;
  - messaggi di errore/avviso e stato «in traduzione» in un riquadro **assoluto** sotto la barra (come l'elenco dei
    suggerimenti, `bg-surface`, bordo, ombra), mostrato solo mentre l'input ha il cursore e i suggerimenti sono chiusi:
    la barra in alto non cambia altezza;
  - `aria-describedby` resta collegato ai messaggi.
  Senza `compact`, il markup e le classi di oggi restano identici.

- [ ] **Passo 3: verifiche e commit**

  Run: `pnpm test && pnpm check && pnpm lint && pnpm test:e2e -- tests/e2e/search.spec.ts`
  Expected: tutto verde, compresi «dalla home la ricerca apre la vista divisa con i risultati» e i due test di errori
  e avvisi della barra.

  ```bash
  git add src/lib/ui/SearchBar.svelte src/lib/ui/go-search.ts src/routes/+page.svelte
  git commit -m "refactor(search): SearchBar compatta e invio della ricerca condiviso"
  ```

---

### Task 3: Barra di ricerca nella barra in alto

**Files:**
- Create: `src/lib/ui/NavSearch.svelte`
- Modify: `src/routes/+layout.svelte`
- Modify: `messages/it.json`, `messages/en.json`
- Test: `tests/e2e/search.spec.ts`, `tests/e2e/collection.spec.ts`

**Interfaces:**
- Consumes: `SearchBar` (`compact`, `label`, `placeholder`, `focus()`) e `goToSearch` dal Task 2; `NlSearch`,
  `loadMode` da `src/lib/ui/nl-search.svelte.ts`; `useToasts` da `src/lib/ui/toast.svelte.ts` (il layout fa già
  `provideToasts()`); `keyToAction` da `src/lib/ui/keyboard.ts`; `data.nlEnabled` dal layout
  (`+layout.server.ts`).
- Produces: `NavSearch.svelte` con prop `{ nlEnabled: boolean }` e metodo esportato `open(): void` (sul telefono apre
  la barra, poi mette il cursore nell'input).

Messaggi nuovi (chiavi a scelta di chi costruisce, testi fissati):

| Uso | it | en |
|---|---|---|
| Nome accessibile della barra (sintassi) | Cerca una carta | Search for a card |
| Segnaposto (sintassi) | Cerca una carta… | Search for a card… |
| Pulsante lente (telefono) | Cerca | Search |
| Pulsante × (telefono) | Chiudi la ricerca | Close search |

In linguaggio naturale nome e segnaposto restano quelli della home (`m.nl_label()`, `m.nl_placeholder()`).

- [ ] **Passo 1: test e2e che falliscono**

  In `tests/e2e/search.spec.ts` (helper nuovo
  `const navBox = (page) => page.getByRole('combobox', { name: /^(Cerca una carta|Search for a card)$/ })`):
  - `test('dalla pagina carta la barra in alto apre i risultati', …)`: `open('/it/card/fdc/163')`, `navBox` fill
    `t:instant`, Enter → URL `/it/search?q=t%3Ainstant`; nella pagina dei risultati `navBox` ha conteggio `0` e la
    barra grande contiene `t:instant`.
  - `test('in home e nei risultati la barra in alto non c’è', …)`: `/it` e `/it/search?q=c%3Ar` → `navBox` conteggio
    `0`.
  - `test('/ porta alla barra in alto, Esc toglie il cursore senza tornare ai risultati', …)`: da
    `/it/search?q=t%3Acreature+c%3Ar` si apre una carta (Invio sulla selezione, come il test esistente con `j`); sulla
    pagina carta `page.keyboard.press('/')` → `navBox` ha il focus; `Escape` → `navBox` non ha il focus e l'URL è
    ancora la pagina carta; un secondo `Escape` → si torna ai risultati.
  - `test('/ sulla pagina di un set porta alla barra in alto', …)`: `open('/it/sets/fdc')`, `/` → `navBox` ha il
    focus.
  - `test('la barra in alto si svuota cambiando pagina', …)`: sulla pagina carta `navBox` fill `fulmine` senza Invio;
    click sul link di un'altra stampa nella tabella → `navBox` ha valore `''`.
  - `test('errori della sintassi nella barra in alto: messaggio sotto, barra in alto della stessa altezza', …)`:
    altezza di `header` prima; `navBox` fill `c:` (o la query d'errore usata dal test esistente sugli errori) → il
    messaggio d'errore è visibile; l'altezza di `header` è la stessa; input e livello colorato
    (`navBox` e il suo fratello `[aria-hidden=true]`) hanno stessi `paddingLeft`, `fontSize`, `lineHeight` calcolati.
  - `test('sul telefono la lente apre la barra e la × la chiude', …)`: `page.setViewportSize({ width: 375, height: 812 })`,
    `open('/it/card/fdc/163')`: `navBox` non visibile; click sul pulsante «Cerca» → `navBox` visibile e con il
    focus; click su «Chiudi la ricerca» → `navBox` non visibile; riaperta, fill `t:instant` + Enter → risultati.
  - `test('linguaggio naturale dalla barra in alto', …)`: come il test esistente «linguaggio naturale: la frase
    diventa una ricerca…», `open('/en')` e click su «Natural language»; poi `open('/en/card/fdc/163')`,
    `naturalBox(page)` (sulla pagina carta è solo quella della barra in alto) fill `red dragons` + Enter → URL
    `/\/en\/search\?q=t%3Adragon%20c%3Ar&ai=red%20dragons/`.

  In `tests/e2e/collection.spec.ts`, nel test esistente della collezione, dopo l'import: la barra della pagina
  (`Cerca carte`) e `navBox` sono entrambe presenti; `/` → `navBox` ha il focus; il resto del test (ricerca nella
  collezione dal campo della pagina) resta com'è.

  Run: `pnpm test:e2e -- tests/e2e/search.spec.ts tests/e2e/collection.spec.ts`
  Expected: FAIL sui test nuovi.

- [ ] **Passo 2: `NavSearch.svelte`**
  - Stato: `value = $state('')`, `opened = $state(false)` (solo telefono), `mode` letta con `loadMode()` al focus
    dell'input e all'apertura (così segue la scelta fatta in home senza ricaricare);
    `natural = $derived(nlEnabled && mode === 'natural')`; `nl = new NlSearch(useToasts())`.
  - Invio: `natural ? nl.submit(text) : goToSearch(text)`; dopo l'invio `value = ''` e `opened = false`.
  - `afterNavigate(() => { value = ''; opened = false; nl.cancel(); })`.
  - Da 640 px (`sm:`): `SearchBar compact` sempre visibile, larga `w-full max-w-sm` dentro un contenitore
    `flex-1 min-w-0`; quando è vuota e senza cursore un piccolo `<kbd>/</kbd>` a destra (`aria-hidden`).
  - Sotto 640 px: pulsante lente (`sm:hidden`, `aria-label` «Cerca», icona SVG `aria-hidden`); con `opened` la
    barra è `absolute inset-x-0 inset-y-0` nell'`header` (che diventa `relative`), sfondo `bg-bg`, `SearchBar compact`
    più il pulsante × («Chiudi la ricerca») che fa `opened = false; nl.cancel()`. Esc nell'input chiude
    (`opened = false`) se i suggerimenti sono già chiusi (`event.defaultPrevented` falso).
  - Esc da 640 px in su: toglie il cursore (`blur`), sempre se `event.defaultPrevented` è falso. Il gestore della
    pagina carta non torna indietro perché il bersaglio è un input (lo fa già oggi).
  - `open()`: `opened = true`, poi `await tick()` e `searchBar.focus()`.

- [ ] **Passo 3: layout**
  - In `+layout.svelte`, `const showNavSearch = $derived(page.route.id !== '/' && page.route.id !== '/search')`;
    `NavSearch` tra il logo e `<nav aria-label={m.nav_main()}>`, che perde `ml-auto` a favore del contenitore della
    barra (gli elementi a destra restano a destra). Senza barra (home, risultati) `nav` tiene `ml-auto`.
  - `<svelte:window onkeydown>` nel layout: se `event.defaultPrevented` o la barra non c'è, niente; con
    `keyToAction(...)` di tipo `focusSearch` (stessa costruzione di `targetIsInput`/`modifier`/`dialog` di
    `ResultsSection`) → `event.preventDefault(); navSearch.open()`.
  - Testi nuovi nei due file dei messaggi.

- [ ] **Passo 4: verificare che passino**

  Run: `pnpm test:e2e`
  Expected: PASS, tutti (anche deck, budget, buy, feedback, collection).

- [ ] **Passo 5: verifiche e commit**

  Run: `pnpm test && pnpm test:int && pnpm check && pnpm lint`
  Expected: tutto verde.

  ```bash
  git add src/lib/ui/NavSearch.svelte src/routes/+layout.svelte messages tests/e2e
  git commit -m "feat(nav): barra di ricerca nella barra in alto"
  ```

- [ ] **Passo 6: controllo a occhio**

  Avviare `pnpm dev` e guardare, a 1280 px e a 375 px: pagina carta, pagina di un set, collezione, editor del deck,
  pagina di accesso. La barra non deve spingere fuori i link a destra; sul telefono la riga in alto resta su una
  riga.
