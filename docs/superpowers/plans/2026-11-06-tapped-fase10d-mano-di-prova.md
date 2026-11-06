# Fase 10 parte D — Mano di prova e statistiche del deck: piano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** una pagina `/deck/[id]/prova` con la mano di prova a mano (nuova mano, mulligan London, pesca, in gioco/in
pescata, comandante a parte) e le statistiche di 10.000 partite simulate in un Web Worker; fino a 5 carte chiave
segnate con una stella e salvate con il deck.

**Architecture:** il server riconosce dal testo e da `produced_mana` che cosa fa ogni carta per il mana (terra, fetch,
artefatto, creatura, magia di rampa) e manda alla pagina un `TrialDeck` compatto. Nel browser tutto è TypeScript puro
in `src/lib/deck/trial/`: costi e pagamento, una partita giocata da un ordine di mazzo dato (`playGame`, testabile carta
per carta), la simulazione con seme (`simulateTrial`) eseguita in un Web Worker, e lo stato della mano a mano. Le stelle
sono una colonna `is_key` di `deck_cards`, cambiata da una nuova rotta dell'API interna.

**Tech Stack:** SvelteKit, Svelte 5, Drizzle + `pnpm db:generate`, Paraglide, Vite Web Worker (`?worker`), Vitest
(unit; int con Docker), Playwright (CDP per rallentare la CPU).

**Spec:** `docs/superpowers/specs/2026-11-05-tapped-fase10-macro-aggiornamento-design.md` §6 (parte D), §2 (vincoli
comuni), §11 (test D).

## Global Constraints

- Indirizzo `/deck/[id]/prova` per entrambe le lingue (`/it/deck/…/prova`, `/en/deck/…/prova`), link dalla pagina del deck accanto a «Versione budget». La vede chi può vedere il deck (`getDeckForViewer`); `cache-control: private, no-store`.
- Contano solo **main** e **commander**; sideboard e «forse» no. Con meno di 7 copie nel main la pagina lo dice e non simula né mescola.
- Mescolamento della prova a mano: `crypto.getRandomValues`. Simulazione: generatore con seme (mulberry32), seme preso da `crypto.getRandomValues`.
- Mulligan London: 7 carte nuove, poi in fondo tante carte quanti i mulligan, scelte dalla persona. Commander: il primo mulligan è gratuito.
- In gioco non si pesca al primo turno. Il comandante (o i due partner) resta da parte, sempre visibile e disponibile.
- Statistiche: **10.000 partite** per «in gioco» e altrettante per «in pescata», in un Web Worker, entro **2 secondi** su un telefono di fascia media (proxy: Chrome con CPU rallentata ×4). Stesso seme → stesso risultato.
- Statistiche dalla mano di 7 **senza mulligan**; la pagina lo dice.
- Ogni probabilità in numero e in parole: «75% (3 mani su 4)» per la mano iniziale, «… partite su …» per il resto.
- Soglie: poche terre = meno di 3 terre in gioco al turno 4; troppe = 7 o più terre viste entro il turno 6.
- Carte chiave: al massimo **5**, solo nel main, le cambia solo il proprietario (pagina di prova ed editor); gli altri le vedono. Il comandante conta da solo, sempre in mano. Senza stelle e senza comandante la riga «Carte chiave» non c'è.
- La pagina elenca le semplificazioni e le carte che il simulatore conta come mana con quanto danno, e dice che il riconoscimento dal testo non funziona su tutte le carte.
- Testi in `messages/it.json` e `messages/en.json` (poi `pnpm paraglide`). Il verso di qualcosa mai dal solo colore; la stella ha `aria-pressed` e un nome.

## Review Focus

1. Un deck che si chiama «Prova» o «Budget»: il suo link `/deck/<id>/prova` aprirebbe la mano di prova invece del deck. `deckSlug` deve evitare anche questi segmenti (oggi evita solo `edit` ed `export`). Test nel Task 1.
2. Righe del main con carte non più nell'indice, o un deck con solo sideboard: nessun errore; quelle copie restano fuori e la pagina dice quante. Test nel Task 7.
3. La prova a mano su un mazzo di 7–8 carte, premendo «Pesca» oltre la fine del mazzo: il turno avanza, nessuna carta, nessun errore. Test nel Task 6.
4. Una sesta stella, o la stella chiesta da chi non è il proprietario: 422 `limit` e 404, e la pagina non cambia la stella. Test nel Task 1 (API) e nel Task 8 (e2e: la sesta stella è disabilitata).
5. Carte bifronte modali con una terra sul retro (per esempio una magia/terra): contano come magie, non come terre, perché conta il fronte; carte con X nel costo lanciabili con X = 0. Test nei Task 2 e 3.

---

### Task 1: Le stelle delle carte chiave nel database e nell'API

**Files:** `src/lib/server/db/tables.ts` (+ migrazione `pnpm db:generate --name deck_key_cards`, poi prettier su `src/lib/server/db/migrations/meta`), `src/lib/server/deck/repo.ts`, `src/lib/server/deck/limits.ts`, `src/lib/server/deck/ids.ts`, `src/lib/server/deck/entries.ts`, `src/lib/server/api/me.ts`, nuova rotta `src/routes/api/me/decks/[id]/key/+server.ts`; tests `tests/int/deck-repo.test.ts`, `tests/int/api-me.test.ts`, `tests/unit/deck/ids.test.ts`.

**Interfaces — Produces:**
- `deck_cards.is_key boolean NOT NULL DEFAULT false` (Drizzle `isKey`).
- `DECK_LIMITS.keyCards = 5`.
- `setKey(db, userId, deckId, oracleId: string, key: boolean): Promise<'ok' | 'not-found' | 'limit'>` in `repo.ts`: solo la riga `main` di quella carta; `not-found` se il deck non è dell'utente o la carta non è nel main; `limit` se le righe con `is_key` sarebbero più di 5. Bloccato con `lockOwned` come `setCard`; `touch` aggiorna il deck.
- `setCard` restituisce anche `isKey: boolean` della riga (`false` se rimossa).
- `moveCard`: una riga che esce dal main perde la stella (`is_key = false`).
- `copyDeck` copia `isKey`; `replaceCards` (import in un deck esistente) mantiene la stella delle carte che restano nel main.
- `DeckRowView.isKey: boolean` (da `deckEntries`); il `RowJson` dell'API ha `isKey`.
- `setKeyApi(ctx, id, body: { oracleId, key })` in `me.ts`; `PUT /api/me/decks/[id]/key` → 200 `{ oracleId, key }`, 400 `invalid` (oracleId non uuid, key non booleano), 404 `not_found`, 422 `limit`.
- `deckSlug`: `RESERVED` = `edit`, `export`, `budget`, `prova`.

- [ ] **Step 1: failing tests**
  - unit `ids.test.ts`: `deckSlug('Prova') === 'deck'`, `deckSlug('Budget') === 'deck'`, `deckSlug('Prova rapida') === 'prova-rapida'`.
  - int `deck-repo.test.ts` (`describe('carte chiave')`): una stella su una carta del main → `ok` e `getDeckForViewer` la riporta; la sesta → `limit`; una carta del sideboard → `not-found`; un altro utente → `not-found`; togliere una stella → `ok`; `moveCard` main→side la toglie; `copyDeck` la copia; `replaceCards` con la stessa carta nel main la tiene, con la carta tolta non c'è più; `setCard` su una carta stellata restituisce `isKey: true`.
  - int `api-me.test.ts`: `PUT …/key` 200 con il corpo `{ oracleId, key: true }`; `key: 'yes'` → 400; il deck di un altro → 404; la sesta → 422 `limit`.
- [ ] **Step 2: run, expect FAIL** — `pnpm exec vitest run --project unit tests/unit/deck/ids.test.ts`; `pnpm exec vitest run --project int tests/int/deck-repo.test.ts tests/int/api-me.test.ts` (colonna e funzioni mancanti).
- [ ] **Step 3: implement** — colonna e migrazione, funzioni del repo, rotta con `meRoute` come `cards/+server.ts`.
- [ ] **Step 4: run, expect PASS**; poi `pnpm test` verde (le fixture che costruiscono `DeckRowView` a mano prendono `isKey: false`).
- [ ] **Step 5: commit** `feat(deck): carte chiave salvate con il deck`.

### Task 2: Generatore, costi e pagamento (puro)

**Files:** create `src/lib/deck/trial/types.ts`, `src/lib/deck/trial/random.ts`, `src/lib/deck/trial/pay.ts`; tests `tests/unit/deck/trial/random.test.ts`, `tests/unit/deck/trial/pay.test.ts`.

**Interfaces — Produces** (`types.ts`):
```ts
export interface Cost { generic: number; pips: ManaColor[][] } // ogni simbolo: i colori che lo pagano
export type ManaRole =
	| { kind: 'none' }
	| { kind: 'land'; colors: ManaColor[]; tapped: boolean; fetch: boolean }
	| { kind: 'rock'; colors: ManaColor[]; amount: number } // permanente non creatura: dal turno in cui entra
	| { kind: 'dork'; colors: ManaColor[]; amount: number } // creatura: dal turno dopo
	| { kind: 'ramp'; lands: number }; // magia che mette terre sul campo: dal turno dopo
export interface TrialCard {
	oracleId: string; name: string; image: string | null; quantity: number;
	cmc: number; cost: Cost; mana: ManaRole; key: boolean;
}
export interface TrialDeck { cards: TrialCard[]; commanders: TrialCard[]; colors: ManaColor[] }
export type ManaUnit = readonly ManaColor[]; // un mana: i colori che può essere
export type Rng = () => number; // [0, 1)
```
`random.ts`: `seeded(seed: number): Rng` (mulberry32), `cryptoRng(): Rng` (da `crypto.getRandomValues`), `shuffle<T>(items: T[], rng: Rng): T[]` (Fisher–Yates sul posto, restituisce l'array), `newSeed(): number`.
`pay.ts`: `costOf(manaSymbols: Record<string, number>): Cost`; `payWith(cost: Cost, units: ManaUnit[], used: boolean[]): boolean` — se pagabile segna in `used` i mana spesi e restituisce true, altrimenti non tocca `used`.

Regole di `costOf`: numeri → generico; `W U B R G` → un simbolo di quel colore; `C` → simbolo `['C']` (solo una fonte incolore); ibrido `W/U` → `['W','U']`; `2/W` → `['W']`; phyrexiano (`W/P`, `G/U/P`) → 1 generico; `X`, `Y`, `Z` → 0; `S` (neve) → 1 generico.

Algoritmo di `payWith` (la spec lo lascia a noi): prima i simboli con meno colori ammessi; per ognuno il mana non usato con meno colori tra quelli che lo pagano (a parità il primo); poi il generico con i mana non usati con meno colori. `C` di un mana vale solo per i simboli `['C']` e il generico.

- [ ] **Step 1: failing tests** — `seeded(42)` dà la stessa sequenza due volte e una diversa con `seeded(43)`; `shuffle` è una permutazione. `costOf({'2':1,'G':2})` = `{generic:2, pips:[['G'],['G']]}`; `costOf({'W/U':1})` pips `[['W','U']]`; `costOf({'B/P':1,'1':1})` generic 2; `costOf({'X':1,'R':1})` generic 0; `costOf({'C':1})` pips `[['C']]`. `payWith`: `{G}{G}` con `[['G'],['G','U']]` sì; `{G}{U}` con `[['G','U'],['G']]` sì (l'ordine non conta); `{W}` con `[['C'],['C']]` no e `used` resta tutto false; `{C}` con `[['G']]` no, con `[['C']]` sì; `{2}` con `[['C'],['R']]` sì; phyrexiano `{B/P}` con `[['R']]` sì; costo vuoto sempre sì.
- [ ] **Step 2: run, expect FAIL** — `pnpm exec vitest run --project unit tests/unit/deck/trial/`.
- [ ] **Step 3: implement**.
- [ ] **Step 4: run, expect PASS**.
- [ ] **Step 5: commit** `feat(trial): costi, pagamento e generatore con seme`.

### Task 3: Che cosa fa una carta per il mana (riconoscimento)

**Files:** create `src/lib/deck/trial/mana.ts`, fixture `tests/fixtures/trial/mana-cards.json`; test `tests/unit/deck/trial/mana.test.ts`.

**Interfaces — Produces:** `manaRole(card: { types: CardType[]; text: string; producedMana: ManaColor[] }, deckColors: ManaColor[]): ManaRole`. `types` e `text` sono del **fronte** (`faces[0]`).

Regole (spec §6.4), sul testo **senza** il testo di richiamo tra parentesi:
- Terra (tipo `land` sul fronte): `colors` = `producedMana`; `tapped` se il testo dice che entra tappata senza condizioni (`enters tapped.` / `enters the battlefield tapped.`, e la frase non contiene `unless` né `If you don't`). Senza `producedMana` e con `search your library for … <tipo> card … onto the battlefield` → `fetch: true` (`<tipo>` = `land` o un tipo base: `Plains`, `Island`, `Swamp`, `Mountain`, `Forest`; Polluted Delta cerca «an Island or Swamp card»), `colors = deckColors`, `tapped` se la terra cercata entra `tapped`. Senza nessuno dei due: `colors: []`.
- Non terra con `producedMana` e un'abilità «Add …» nel testo: permanente non creatura (`artifact`, `enchantment`, `planeswalker`, `battle`) → `rock`; creatura → `dork`; istantanei e stregonerie → `none` (rituali). `amount`: parola numerica davanti a `mana` (`Add two mana of any one color` → 2), altrimenti i simboli `{…}` della prima alternativa dopo `Add` fino a ` or ` o al punto (`{C}{C}` → 2, `{R} or {G}` → 1); se non si legge, 1.
- Non terra senza abilità di mana il cui testo cerca carte `land` o di un tipo base (Three Visits: «a Forest card») e le mette `onto the battlefield` → `ramp`; `lands` = 1 se dice `put one … onto the battlefield` (Cultivate), altrimenti il numero dopo `search your library for (up to)` (`two` → 2), altrimenti 1.
- Tutto il resto → `none` (anche chi crea Tesori: l'«Add» è solo nel testo di richiamo).

- [ ] **Step 1: costruire la fixture** — uno script usa-e-getta (non committato) scarica da `https://api.scryfall.com/cards/named?exact=<nome>` (solo dati delle carte, nessun dato personale; 100 ms tra le richieste) e salva per ogni carta `name`, il `type_line` e l'`oracle_text` del fronte (`card_faces[0]` se c'è), `produced_mana`. Carte: Forest, Command Tower, Breeding Pool, Selesnya Guildgate, Temple Garden, Hinterland Harbor, Evolving Wilds, Polluted Delta, Fabled Passage, Ancient Tomb, Maze of Ith, Sol Ring, Arcane Signet, Mind Stone, Gilded Lotus, Worn Powerstone, Llanowar Elves, Birds of Paradise, Rampant Growth, Cultivate, Kodama's Reach, Explosive Vegetation, Three Visits, Dark Ritual, Smothering Tithe, Lightning Bolt, Agadeem's Awakening.
- [ ] **Step 2: failing test** — una tabella `nome → ruolo atteso` con `deckColors = ['W','U','B','R','G']`: Forest land G non tappata; Command Tower land WUBRG; Breeding Pool non tappata (`If you don't`); Selesnya Guildgate tappata; Hinterland Harbor non tappata (`unless`); Evolving Wilds fetch tappata, colori del mazzo; Polluted Delta fetch non tappata; Fabled Passage fetch tappata; Ancient Tomb land `['C']`; Maze of Ith land `[]`; Sol Ring rock C ×2; Arcane Signet rock 1; Mind Stone rock C ×1; Gilded Lotus rock ×3; Worn Powerstone rock C ×2 (entra tappato, ma la spec dà ai permanenti non terra il mana dal turno in cui entrano: semplificazione, detta nella pagina); Ancient Tomb dà 2 mana ma le terre ne danno sempre 1 (semplificazione, detta nella pagina); Llanowar Elves dork G ×1; Birds of Paradise dork ×1; Rampant Growth ramp 1; Cultivate ramp 1; Kodama's Reach ramp 1; Explosive Vegetation ramp 2; Three Visits ramp 1; Dark Ritual none; Smothering Tithe none; Lightning Bolt none; Agadeem's Awakening (fronte stregoneria) none. Le voci della tabella sono il contratto: se una carta reale smentisce una regola, si cambia la regola, non l'atteso, e si annota la decisione.
- [ ] **Step 3: run, expect FAIL** — `pnpm exec vitest run --project unit tests/unit/deck/trial/mana.test.ts`.
- [ ] **Step 4: implement**.
- [ ] **Step 5: run, expect PASS**.
- [ ] **Step 6: commit** `feat(trial): riconoscimento delle fonti di mana dal testo`.

### Task 4: Una partita da un ordine di mazzo dato

**Files:** create `src/lib/deck/trial/game.ts`; test `tests/unit/deck/trial/game.test.ts` (con un helper `trialCard(name, over)` in `tests/unit/deck/trial/helpers.ts`).

**Interfaces — Produces:**
```ts
export interface GameLog { // indice 0 = turno 1
	landDrop: boolean[]; landsOnField: number[]; landsSeen: number[];
	casts: number[][]; // cmc delle carte lanciate in ogni turno
	keyTurn: Record<string, number | null>; // oracleId → primo turno in mano e pagabile
}
export function playGame(deck: TrialDeck, library: number[], opts: { onThePlay: boolean; turns: number }): GameLog
```
`library`: indici di `deck.cards`, una voce per copia, nell'ordine di pesca; le prime 7 sono la mano iniziale.

Ogni turno, nell'ordine: pesca (non al turno 1 in gioco; mazzo finito → niente); mana disponibile = terre (le tappate dal turno dopo, le fetch come terre), rock (anche quelli entrati in questo turno), dork e terre da rampa entrati prima di questo turno; gioca una terra: quella che dà più colori **mancanti** (colori dei simboli delle carte in mano e dei comandanti non lanciati che le fonti in gioco non danno), a parità la non tappata, poi la prima; controlla le carte chiave (in mano o comandante, pagabili con tutto il mana del turno); lancia la rampa (`rock`, `dork`, `ramp`) che può pagare, dalla più economica, finché può; poi la carta non terra più cara che può pagare, e ripete finché ne trova. I comandanti stanno sempre «in mano» finché non sono lanciati. `landsSeen` = carte terra tra quelle viste (mano iniziale + pescate); `landsOnField` = terre giocate + terre messe dalla rampa.

- [ ] **Step 1: failing tests** — mazzi costruiti con l'helper, ordine fisso:
  - solo Forest, in gioco: `landDrop` sempre true, `landsSeen[0] = 7`, turno 2 = 8, nessun lancio.
  - in pescata: al turno 1 si pesca (`landsSeen[0] = 8` con sole terre).
  - Forest + Sol Ring ({1}) + una carta da 3 ({2}{G}): turno 1 Forest, Sol Ring; turno 2 Forest → 4 mana (2 terre + 2) e la carta da 3 lanciata al turno 2.
  - Llanowar Elves al turno 1: il suo mana solo dal turno 2.
  - una terra tappata giocata al turno 1 non paga una carta da 1 al turno 1.
  - Rampant Growth al turno 2: `landsOnField[1] = 3`, e la terra in più paga solo dal turno 3.
  - in mano Island e Forest, una carta `{G}` in mano, in gioco solo Island: gioca Forest.
  - `{C}` non pagato da Forest; phyrexiano pagato da Forest.
  - comandante `{2}{G}` con 3 Forest: `keyTurn[comandante] = 3` e lanciato al turno 3; carta chiave `{1}{U}` nel mazzo al 9° posto con sole Island: `keyTurn` = il turno in cui viene pescata; mai pescata → null.
  - mazzo di 8 carte e 10 turni: nessun errore.
- [ ] **Step 2: run, expect FAIL** — `pnpm exec vitest run --project unit tests/unit/deck/trial/game.test.ts`.
- [ ] **Step 3: implement** — array di interi e `payWith`; nessuna allocazione per carta dentro il ciclo dei turni oltre il necessario (serve al Task 5).
- [ ] **Step 4: run, expect PASS**.
- [ ] **Step 5: commit** `feat(trial): una partita simulata turno per turno`.

### Task 5: 10.000 partite, le statistiche e le parole

**Files:** create `src/lib/deck/trial/simulate.ts`, `src/lib/deck/trial/odds.ts`; tests `tests/unit/deck/trial/simulate.test.ts`, `tests/unit/deck/trial/odds.test.ts`.

**Interfaces — Produces:**
```ts
export const TRIAL_GAMES = 10_000;
export const TRIAL_TURNS = 10;
type Four = [number, number, number, number];
export interface SideStats {
	landEveryTurn: Four; // terra giocata in ogni turno fino al 1°, 2°, 3°, 4°
	landsSeen: Four;     // media delle terre viste ai turni 2, 3, 4, 5
	screw: number;       // meno di 3 terre in gioco al turno 4
	flood: number;       // 7 o più terre viste entro il turno 6
	anySpell: Four; onCurve: Four; // turni 1–4: almeno una magia; una con cmc = turno
	keys: Array<{ oracleId: string; name: string; meanTurn: number | null; reached: number; by: [number, number, number] }>;
}
export interface TrialStats { games: number; opening: { low: number; mid: number; high: number }; play: SideStats; draw: SideStats }
export function simulateTrial(deck: TrialDeck, opts: { seed: number; games?: number; turns?: number }): TrialStats
export type Odds = { kind: 'never' | 'always' | 'rare' | 'almost' } | { kind: 'fraction'; k: number; n: number };
export function oddsOf(p: number): Odds
export function percentLabel(p: number): string // '75%', '<1%', '>99%', '0%', '100%'
```
- `simulateTrial`: un generatore `seeded(seed)`; per ogni partita un solo mescolamento usato sia in gioco sia in pescata (i due lati si confrontano sulle stesse mani). `opening` dalle prime 7: 0–1, 2–4, 5+ terre. `keys`: le carte con `key` e i comandanti; `meanTurn` sulle partite in cui succede entro `turns` (null se mai), `reached` = quota di quelle partite, `by` = entro il 4°, 5°, 6°.
- `oddsOf`: 0 → `never`; 1 → `always`; < 0,05 → `rare`; > 0,95 → `almost`; altrimenti la frazione `k/n` con `n` da 2 a 10 più vicina a `p` (a parità il `n` più piccolo).
- `percentLabel`: arrotondato all'intero; tra 0 e 0,005 esclusi `<1%`, tra 0,995 e 1 esclusi `>99%`.

- [ ] **Step 1: failing tests**
  - solo terre (60 Forest): `opening.high = 1`, `landEveryTurn` tutti 1, `screw 0`, `flood 1`, `anySpell` tutti 0.
  - nessuna terra (60 carte da {1}{R}): `opening.low = 1`, `landEveryTurn` tutti 0, `anySpell` tutti 0, `screw 1`.
  - 17 terre su 40 (le altre {5}): `opening.mid` entro ±0,015 dall'ipergeometrica esatta (calcolata nel test), `landsSeen[0]` in pescata entro ±0,05 da `9 × 17/40`.
  - stesso seme → `toEqual`; seme diverso → risultati diversi.
  - con un comandante: `keys[0].oracleId` è il comandante; senza stelle né comandante `keys` è vuoto.
  - tempo: un mazzo di 100 carte (36 terre, 10 rampe, il resto da 1 a 6) con `TRIAL_GAMES` finisce in meno di **700 ms** su questa macchina (proxy dei 2 s su telefono; il vero controllo è l'e2e del Task 8).
  - `oddsOf(0.75)` → 3 su 4; `oddsOf(0.5)` → 1 su 2; `oddsOf(0.12)` → 1 su 8; `oddsOf(0.03)` → `rare`; `oddsOf(0.97)` → `almost`; `oddsOf(0)`/`(1)`. `percentLabel(0.004) = '<1%'`, `(0.996) = '>99%'`, `(0.754) = '75%'`.
- [ ] **Step 2: run, expect FAIL** — `pnpm exec vitest run --project unit tests/unit/deck/trial/simulate.test.ts tests/unit/deck/trial/odds.test.ts`.
- [ ] **Step 3: implement**.
- [ ] **Step 4: run, expect PASS** (se il tempo supera 700 ms: profilare `playGame`, non alzare la soglia).
- [ ] **Step 5: commit** `feat(trial): statistiche su 10.000 partite con seme`.

### Task 6: La mano a mano (puro)

**Files:** create `src/lib/deck/trial/hand.ts`; test `tests/unit/deck/trial/hand.test.ts`.

**Interfaces — Produces:**
```ts
export interface HandState {
	library: number[]; hand: number[]; mulligans: number; toBottom: number;
	turn: number; // 0 = mano iniziale, prima di «Pesca»
	onThePlay: boolean;
}
export function newHand(deck: TrialDeck, onThePlay: boolean, rng: Rng): HandState
export function mulligan(state: HandState, commander: boolean, rng: Rng): HandState
export function putOnBottom(state: HandState, handIndex: number): HandState
export function drawCard(state: HandState): HandState
export function landsInHand(state: HandState, deck: TrialDeck): number
```
Funzioni senza effetti: restituiscono uno stato nuovo. `mulligan` solo a turno 0 e con `toBottom = 0` (altrimenti restituisce lo stato com'è): rimette tutto nel mazzo, mescola, pesca 7, `mulligans + 1`, `toBottom = max(0, mulligans − (commander ? 1 : 0))`. `putOnBottom` sposta la carta in fondo al mazzo e scala `toBottom`. `drawCard` solo con `toBottom = 0`: `turn + 1`, pesca una carta tranne al turno 1 in gioco; mazzo finito → solo il turno avanza. Cambiare «in gioco / in pescata» nella pagina dà una mano nuova.

- [ ] **Step 1: failing tests** (con `seeded`) — `newHand`: 7 in mano, il resto nel mazzo, nessuna carta persa (multinsieme uguale al mazzo). Primo mulligan senza commander: `toBottom 1`; con commander: `toBottom 0`; secondo con commander: 1. `putOnBottom` → 6 in mano e la carta è l'ultima del mazzo. `drawCard` in gioco: turno 1 senza carta, turno 2 con una; in pescata turno 1 con una. `mulligan` dopo il turno 0 non fa niente. Mazzo di 8 carte: 5 «Pesca» → turno 5, nessun errore, mano di 8. `landsInHand` conta le carte con `mana.kind === 'land'`.
- [ ] **Step 2: run, expect FAIL** — `pnpm exec vitest run --project unit tests/unit/deck/trial/hand.test.ts`.
- [ ] **Step 3: implement**.
- [ ] **Step 4: run, expect PASS**.
- [ ] **Step 5: commit** `feat(trial): mano di prova con mulligan London`.

### Task 7: Dal deck al `TrialDeck`, e la rotta

**Files:** create `src/lib/server/pages/deck-trial.ts`, `src/routes/deck/[id]/prova/+page.server.ts`; test `tests/int/deck-pages.test.ts` (`describe('/deck/[id]/prova')`).

**Interfaces — Consumes:** `manaRole` (Task 3), `costOf` (Task 2), `DeckView` con `isKey` (Task 1). **Produces:**
```ts
export interface TrialPage {
	deck: { id: string; name: string; slug: string };
	isOwner: boolean;
	trial: TrialDeck;
	copies: number;  // copie del main che il simulatore usa
	unknown: number; // copie di main e commander non più nell'indice
}
export function trialPage(index: SearchIndex, view: DeckView): TrialPage
```
`load` come `budget/+page.server.ts`: id non valido o deck non visibile → 404; indice in caricamento → `{ loading: true }`; altrimenti `{ loading: false, ...trialPage(...), signedIn }`. Colori del mazzo = identità di colore delle carte di main e commander (lettere WUBRG), vuota → `['C']`. Immagine = quella della stampa della riga in formato `small` (`/normal/` → `/small/`). `key` dalla riga; i comandanti hanno sempre `key: false` (contano da soli). Una riga main di una carta presente anche come comandante resta nel main.

- [ ] **Step 1: failing tests** — deck pubblico visto da un anonimo: 200 con `trial.cards` del solo main (sideboard e «forse» assenti) e `copies` giusto; deck privato di un altro → 404; Sol Ring del seed ha `mana: { kind: 'rock', colors: ['C'], amount: 2 }` e un'immagine `/small/`; una carta stellata ha `key: true`; un deck con una riga di commander ha `trial.commanders` di una carta; una riga con `oracle_id` non nell'indice → fuori dalle carte e `unknown` = le sue copie; un deck con solo sideboard → `copies 0`, nessun errore.
- [ ] **Step 2: run, expect FAIL** — `pnpm exec vitest run --project int tests/int/deck-pages.test.ts`.
- [ ] **Step 3: implement**.
- [ ] **Step 4: run, expect PASS**.
- [ ] **Step 5: commit** `feat(trial): il mazzo per la mano di prova dal server`.

### Task 8: La pagina, il worker, le stelle nell'editor

**Files:** create `src/routes/deck/[id]/prova/+page.svelte`, `src/lib/deck/trial/stats.worker.ts`, `src/lib/ui/TrialHand.svelte`, `src/lib/ui/TrialStats.svelte`, `src/lib/ui/KeyCards.svelte`; modify `src/routes/deck/[id]/[[slug]]/+page.svelte` (link), `src/routes/deck/[id]/edit/+page.svelte` e `src/lib/ui/deck-editor.svelte.ts` (stella), `messages/it.json`, `messages/en.json`; tests `tests/unit/ui/deck-editor.test.ts` (o il file che già prova `DeckEditor`), nuovo `tests/e2e/trial.spec.ts`.

**Interfaces — Consumes:** tutto da Task 2–7. **Produces:** `DeckEditor.setKey(oracleId: string, key: boolean): Promise<void>` (ottimista con `#change`, rollback se l'API dice no) e `EditorRow.isKey?: boolean` (`#put` prende `isKey` dalla riga del server, così un cambio di copie non toglie la stella); il worker riceve `{ deck: TrialDeck; seed: number }` e risponde `{ stats: TrialStats; ms: number }`.

Pagina, dall'alto:
1. Titolo «Mano di prova» e nome del deck con link al deck. Meno di 7 copie: solo «Servono almeno 7 carte nel main per la mano di prova.» Copie sconosciute: «{n} carte non riconosciute sono escluse.»
2. **Prova a mano** (`TrialHand`): pulsanti «Nuova mano», «Mulligan», «Pesca», interruttore «In gioco / In pescata» (un `radiogroup`); riga «Turno {turn} · {library} carte nel mazzo · {lands} terre in mano» (turno 0 = «Mano iniziale»); dopo un mulligan «Metti in fondo {n} carte» e ogni carta della mano diventa un pulsante; comandanti a parte sotto «Comandante». Immagini `small` con `alt` = nome, griglia che va a capo sul telefono. Mescolamento con `cryptoRng()`.
3. **Statistiche** (`TrialStats`): «Su 10.000 partite simulate, dalla mano di 7 senza mulligan.» Mentre il worker calcola: «Calcolo…» (`aria-live="polite"`). Tabelle con due colonne «In gioco» e «In pescata» (la mano iniziale una sola colonna): le righe della tabella della spec §6.3, ogni probabilità come `percentLabel` + parole da `oddsOf`, per esempio «75% (3 mani su 4)». Carte chiave: una riga per carta con «turno medio {t}» (o «mai entro il 10° turno»), e le tre probabilità entro il 4°, 5°, 6°; la riga non c'è senza stelle e senza comandante. `data-testid="trial-stats"` con `data-ms` (tempo misurato nel worker).
4. **Carte chiave** (`KeyCards`): il proprietario vede le carte non terra del main con una stella (`button`, `aria-pressed`, nome «Carta chiave: {name}»), disabilitata se ce ne sono già 5 e questa non è tra quelle; ogni cambio chiama `PUT /api/me/decks/<id>/key`, aggiorna la stella e rilancia il worker; un errore rimette la stella com'era e lo dice. Gli altri vedono solo l'elenco delle stelle.
5. **Come gioca la simulazione**: le semplificazioni di §6.4 in un elenco breve (più le nostre: ogni terra dà 1 mana; artefatti e creature che entrano tappati o si sacrificano contano come gli altri), «Il riconoscimento dal testo funziona sulla maggior parte delle carte, non su tutte.», e l'elenco «Carte contate come mana»: nome e quanto danno («Sol Ring: 2 mana incolori, dal turno in cui entra», «Llanowar Elves: 1 mana, dal turno dopo», «Cultivate: 1 terra in più, dal turno dopo», «Evolving Wilds: terra di tutti i colori del mazzo»).

Il worker si crea al montaggio con `await import('#lib/deck/trial/stats.worker.ts?worker')` (mai durante il rendering sul server), seme da `newSeed()`, e si chiude quando la pagina si smonta o parte un nuovo calcolo. Senza JavaScript: un `<noscript>` dice che la prova e le statistiche hanno bisogno di JavaScript.

Editor: nelle azioni delle righe del **main** una stella (`aria-pressed`, «Carta chiave: {name}», disabilitata a 5) che chiama `editor.setKey`.

Testi principali (`trial_*`): `trial_link` «Mano di prova», `trial_new_hand` «Nuova mano», `trial_mulligan` «Mulligan», `trial_draw` «Pesca», `trial_on_play` «In gioco», `trial_on_draw` «In pescata», `trial_odds_hands` «{k} mani su {n}», `trial_odds_games` «{k} partite su {n}», `trial_odds_never` «mai», `trial_odds_always` «sempre», `trial_odds_rare` «meno di 1 su 20», `trial_odds_almost` «quasi sempre», `trial_key_star` «Carta chiave: {name}», `trial_too_few`, `trial_unknown`, `trial_heading_stats`, `trial_note`, più le etichette delle righe; inglese corrispondente.

- [ ] **Step 1: failing tests**
  - unit `DeckEditor.setKey`: con un `fetch` finto 200 la riga ha `isKey: true`; con 422 `limit` torna false e `onerror('limit')`.
  - e2e `trial.spec.ts`, utente finto come `budget.spec.ts`: importa «Rampa» con `4 Sol Ring\n4 Llanowar Elves\n4 Birds of Paradise\n4 Lightning Bolt\n4 Dark Ritual\n4 Lotus Petal\n18 Forest\n18 Island` (carte delle fixture `mini`; 6 carte non terra, così la sesta stella esiste); dalla pagina del deck il link «Mano di prova» apre `/it/deck/<id>/prova`; 7 immagini in mano; «Mulligan» → «Metti in fondo 1 carta», un clic su una carta → 6 in mano; «Pesca» in gioco → «Turno 1» e ancora 6; le statistiche compaiono e contengono un testo che corrisponde a `/\d+% \(\d+ mani su \d+\)/`; «Carte contate come mana» contiene «Sol Ring» e «Llanowar Elves»; stella su Lightning Bolt → dopo il ricaricamento è ancora premuta e compare la riga «Lightning Bolt» tra le carte chiave; con 5 stelle la sesta è disabilitata.
  - e2e tempo: un deck di 100 carte (10 copie di ognuna delle 6 carte non terra, 20 Forest, 20 Island), CPU rallentata ×4 via CDP `Emulation.setCPUThrottlingRate`, `data-ms` delle statistiche sotto **2000**.
  - e2e: un deck chiamato «Prova» si apre dal suo link (slug `deck`).
- [ ] **Step 2: run, expect FAIL** — `pnpm exec vitest run --project unit tests/unit/ui/`; `pnpm exec playwright test tests/e2e/trial.spec.ts`.
- [ ] **Step 3: implement** — componenti, worker, testi (`pnpm paraglide`), link e stella nell'editor.
- [ ] **Step 4: run, expect PASS**; poi `pnpm check`, `pnpm lint`, `pnpm test` e tutta la suite e2e (`PW_SKIP_BUILD=1` solo dopo una build fresca). Controllo a occhio a 1280 e 375 px (le immagini vanno a capo, nessuno scorrimento orizzontale).
- [ ] **Step 5: commit** `feat(trial): pagina della mano di prova con statistiche e carte chiave`.
