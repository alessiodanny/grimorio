# Tapped fase 6 — Piano di implementazione: versione budget di un deck

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** dato un deck e un tetto di spesa, proporre sostituzioni più economiche e simili, con motivazioni; l'utente
sceglie, vede prima/dopo e salva un nuovo deck legale.

**Architecture:** la somiglianza è TypeScript puro in `src/lib/budget/` (funzioni riconosciute, TF-IDF compatto,
filtri, punteggio, motivazioni, proposta per il tetto) su un modello costruito una volta per indice. Il server
(`src/lib/server/budget/`) unisce deck, collezione e modello e salva il risultato con `createDeck`. La pagina
`/deck/{id}/budget` mostra le scelte e ricalcola totale e legalità nel browser con `checkLegality`.

**Tech Stack:** quello delle fasi precedenti; nessuna dipendenza nuova.

**Spec:** `docs/superpowers/specs/2026-10-29-tapped-fase6-deck-budget-design.md`. Dove la specifica fissa un valore,
vale la specifica.

## Global Constraints

- Deterministico: stessi dati, stesse proposte (a parità decide il nome della carta).
- Nessun dato nuovo nel database, nessuna chiamata esterna.
- Il deck privato di un altro non finisce mai nella pagina; la collezione è solo del proprietario.
- Ogni testo visibile in italiano e inglese (`messages/*.json`).
- TDD per la logica pura.

## Tasks

### Task 1: Funzioni riconosciute

**Files:** `src/lib/budget/roles.ts`, `tests/unit/budget/roles.test.ts`

- [ ] `ROLES` e `rolesOf(text)` (§5.3), con testi di carte reali per ogni funzione e falsi positivi noti.
- [ ] Commit.

### Task 2: Testo

**Files:** `src/lib/budget/text.ts`, `tests/unit/budget/text.test.ts`

- [ ] `tokenize(text, names)`, `buildVectors(docs)` (vocabolario, IDF, vettori ordinati e normalizzati in array
      tipizzati), `cosine(a, b)`.
- [ ] Commit.

### Task 3: Alternative

**Files:** `src/lib/budget/similar.ts`, `tests/unit/budget/similar.test.ts`

- [ ] `buildBudgetModel(cards)`: per carta tipi, funzioni, vettore, prezzo, terra/base, colori prodotti.
- [ ] `alternatives(model, card, context)` con i filtri (§5.1), il punteggio (§5.2) e le motivazioni (§5.4).
- [ ] Commit.

### Task 4: Proposta per il tetto

**Files:** `src/lib/budget/plan.ts`, `tests/unit/budget/plan.test.ts`

- [ ] Spesa e copie da comprare (§4); proposta greedy con pulizia (§6); alternative non riusate.
- [ ] Commit.

### Task 5: Servizio

**Files:** `src/lib/server/budget/run.ts`, `tests/int/budget.test.ts`

- [ ] `budgetPage(db, index, deckId, viewer, params)`: deck visibile, collezione del proprietario, modello in cache per
      indice, risultato per la pagina.
- [ ] `saveBudgetDeck(...)`: controlli del §8, `createDeck`, errori `illegal`/`limit`/`not-found`.
- [ ] Taratura sui dati reali (script in scratchpad) e tempo per un deck da 100 carte.
- [ ] Commit.

### Task 6: Pagina

**Files:** `src/routes/deck/[id]/budget/+page.server.ts`, `+page.svelte`, `src/lib/ui/BudgetSwap.svelte`, messaggi,
pulsante sul deck

- [ ] Form del tetto, scelte, riepilogo e legalità dal vivo, salvataggio.
- [ ] Commit.

### Task 7: End-to-end e chiusura

- [ ] `tests/e2e/budget.spec.ts`: dal deck alla pagina, scelta, salvataggio del nuovo deck.
- [ ] `pnpm check`, `lint`, `test`, `test:int`, `test:e2e`; deviazioni nella specifica; memoria aggiornata.
