# Fase 10 parte E — Avvisi: piano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** un centro avvisi (campanella con i non letti, pagina `/notifications`), notifiche push Web Push (al massimo
una al giorno per persona, con un riepilogo) e il sito installabile (manifest e service worker solo per le push);
gli avvisi vengono dalla lista dei desideri (F) e dalle ricerche salvate (G), con un passo notturno separato dopo i
prezzi (`worker/alerts.ts`).

**Architecture:** F e G restano come sono e segnano gli eventi (`wishlist_items.triggered_at`,
`saved_searches.new_at` e `new_count`). Il passo degli avvisi esegue i loro controlli (spostati fuori da `runPrices`),
poi trasforma gli eventi nuovi in righe di `notifications` (una per evento, idempotente grazie a `notified_at` /
`notified_count`), poi manda al più una push al giorno a chi ha avvisi non letti. Le push usano la libreria
`web-push` con chiavi VAPID dall'ambiente; senza chiavi si saltano. Il service worker gestisce solo `push` e
`notificationclick`.

**Tech Stack:** SvelteKit (service worker di `src/service-worker.ts`), Svelte 5, Drizzle + `pnpm db:generate`,
postgres.js, `web-push` (nuova dipendenza), Paraglide, Vitest (unit; int con Docker), Playwright.

**Spec:** `docs/superpowers/specs/2026-11-05-tapped-fase10-macro-aggiornamento-design.md` §7 (parte E), §2 (vincoli
comuni: le push passano cifrate dai servizi dei browser, detto nella privacy), §8 e §9 (gli eventi di F e G), §11 (test
E), §1 (da evitare: più di una push al giorno, push che non si possono spegnere).

## Global Constraints

- Campanella nella barra in alto per chi ha un account, con il numero dei non letti («9+» oltre 9); porta a `/notifications`: elenco, il più recente in alto, ognuno con il proprio link; **aprire la pagina li segna come letti**. Gli avvisi si tengono **90 giorni**.
- Web Push con `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`. Senza chiavi le push sono spente e il centro avvisi funziona lo stesso.
- Le push si attivano dall'account con un pulsante, **per ogni dispositivo**; il permesso del browser si chiede **solo dopo il clic**, mai all'apertura del sito.
- **Al massimo una push al giorno per persona**, con un riepilogo («2 carte sotto la tua soglia, 1 ricerca con carte nuove»); toccandola si apre `/notifications`. Le iscrizioni che il servizio dichiara scadute (**404/410**) si cancellano.
- Manifest: nome Tapped, icone 192, 512 e maschera, `display: standalone` (l'«apertura a tutto schermo» della spec: il sito si apre come un'app, senza barra del browser; `fullscreen` nasconderebbe anche la barra di stato del telefono *(nostra scelta)*), colori del tema scuro (`#141417`). Il service worker gestisce **solo** push e clic sulle notifiche: **nessuna cache delle pagine**.
- Su Safari per iPhone fuori dalla schermata Home, al posto del pulsante si spiega come fare: «Condividi» → «Aggiungi alla schermata Home».
- Una volta al giorno, **dopo il job dei prezzi**, un passo separato (`worker/alerts.ts`) avviato quando i prezzi finiscono; se fallisce non fa fallire i prezzi; rilanciato non manda avvisi doppi.
- Nell'account: interruttori per tipo di avviso (soglie della lista dei desideri, carte nuove delle ricerche salvate) e per le push. La privacy dice cosa si salva e chi consegna le push (Google, Apple, Mozilla, **cifrate**).
- Solo il proprietario vede i propri avvisi; cancellare l'account cancella avvisi e iscrizioni (FK `ON DELETE CASCADE`); sono nel file dei dati.
- Testi in `messages/it.json` e `messages/en.json` (poi `pnpm paraglide`).

## Review Focus

1. Il passo degli avvisi rilanciato lo stesso giorno (o dopo un errore a metà): nessun avviso doppio e nessuna seconda push. Test nei Task 2 e 3.
2. Il servizio push risponde 404/410 per un dispositivo e 500 per un altro: il primo si cancella, il secondo resta, gli altri utenti ricevono lo stesso. Test nel Task 3.
3. Chi spegne un tipo di avviso non ne riceve; riaccendendolo non arriva una valanga di avvisi vecchi. Test nel Task 2.
4. Senza chiavi VAPID: il centro avvisi funziona, nessuna push si tenta, l'account non mostra il pulsante. Test nei Task 3 e 6.
5. Una soglia della lista dei desideri riarmata e poi scattata di nuovo dà un nuovo avviso; un «Salva» senza modifiche, o «Ho visto» su una ricerca, no. Test nel Task 2.

---

### Task 1: Tabelle e repository degli avvisi

**Files:** `src/lib/server/db/tables.ts` (+ `pnpm db:generate --name alerts`, prettier su `migrations/meta`), create `src/lib/server/alerts/repo.ts`; modify `src/lib/server/searches/repo.ts` (`markSearchSeen` azzera anche `notified_count`), `src/lib/server/auth/users.ts` (`exportUser`); tests `tests/int/alerts-repo.test.ts`, `tests/int/account.test.ts`, `tests/int/searches-repo.test.ts`.

**Interfaces — Produces:**
- `notifications`: `id bigserial`; `user_id` FK `users` `ON DELETE CASCADE`; `kind text` (`'wishlist' | 'search'`); `payload jsonb` (vedi `NotificationPayload`); `created_at timestamptz DEFAULT now()`; `read_at timestamptz NULL`. Indice `(user_id, created_at DESC)`.
- `push_subscriptions`: `id serial`; `user_id` FK `ON DELETE CASCADE`; `endpoint text UNIQUE`; `p256dh text`; `auth text`; `locale text` (`it`/`en`, la lingua della pagina che ha attivato le push); `created_at`. Nessun user agent.
- `users`: `alerts_wishlist boolean DEFAULT true`, `alerts_searches boolean DEFAULT true`, `last_push_on date NULL`.
- `wishlist_items.notified_at timestamptz NULL`; `saved_searches.notified_count integer DEFAULT 0`.
- `type NotificationPayload = { kind: 'wishlist'; wishId: number; name: string; priceCents: number; anyPrinting: boolean; set: string | null; cn: string | null } | { kind: 'search'; searchId: number; name: string; count: number; cards: NewCardRef[] }`.
- `listNotifications(db, userId, limit = 100)`, `unreadCount(db, userId): Promise<number>`, `markAllRead(db, userId)`, `purgeNotifications(sql, now: Date)` (oltre 90 giorni), `savePushSubscription(db, userId, { endpoint, p256dh, auth, locale })` (un endpoint già noto passa all'utente attuale), `deletePushSubscription(db, userId, endpoint): Promise<boolean>`, `alertSettings(db, userId)` / `setAlertSettings(db, userId, { wishlist?, searches? })`.
- `exportUser` aggiunge `notifications: [{ kind, payload, createdAt, readAt }]` e `pushDevices: number` (quanti dispositivi, mai gli endpoint).

- [ ] **Step 1: failing tests** — lettura e conteggio dei non letti solo propri; `markAllRead`; `purgeNotifications` cancella solo le righe oltre 90 giorni; `savePushSubscription` due volte con lo stesso endpoint → una riga (e passa a un altro utente se è lui a risalvarla); `deletePushSubscription` di un altro → false; impostazioni predefinite `{ wishlist: true, searches: true }` e cambiabili; cancellare l'utente cancella avvisi e iscrizioni; `markSearchSeen` azzera `notified_count`; l'export contiene gli avvisi e il numero dei dispositivi.
- [ ] **Step 2: run, expect FAIL** — `pnpm exec vitest run --project int tests/int/alerts-repo.test.ts tests/int/account.test.ts tests/int/searches-repo.test.ts`.
- [ ] **Step 3: implement**.
- [ ] **Step 4: run, expect PASS**; `pnpm test:int` (i test di schema si aggiornano).
- [ ] **Step 5: commit** `feat(alerts): tabelle e repository degli avvisi`.

### Task 2: Dagli eventi di F e G agli avvisi

**Files:** create `src/lib/server/alerts/collect.ts`; tests `tests/int/alerts-collect.test.ts`.

**Interfaces — Consumes:** Task 1. **Produces:** `collectNotifications(sql, now: Date): Promise<{ wishlist: number; searches: number; users: string[] }>` (`users`: chi ha avvisi nuovi in questo giro), in una transazione:
- lista dei desideri: righe con `triggered AND triggered_at IS NOT NULL AND (notified_at IS NULL OR triggered_at > notified_at)` → un avviso `wishlist` (prezzo `price_cents`, nome, stampa o qualsiasi) se `users.alerts_wishlist`; in ogni caso `notified_at = triggered_at`;
- ricerche salvate: righe con `new_count > notified_count` → un avviso `search` con `count = new_count − notified_count` e le ultime `count` carte di `new_cards` (al più 20) se `users.alerts_searches`; in ogni caso `notified_count = new_count`.
Così un tipo spento non accumula arretrati, e un rilancio non crea doppioni.

- [ ] **Step 1: failing tests** — una soglia scattata → un avviso con nome e prezzo; secondo giro → nessun nuovo avviso; la stessa riga riarmata e scattata di nuovo (`triggered_at` più recente) → un secondo avviso; una ricerca con `new_count 3` → «3»; poi `new_count 5` → avviso da 2 con le ultime due carte; «Ho visto» (`new_count 0`, `notified_count 0`) e poi 1 nuova → avviso da 1; `alerts_wishlist = false` → nessun avviso ma `notified_at` scritto, e riaccendendo non arriva niente di vecchio; `users` contiene solo chi ha avvisi nuovi.
- [ ] **Step 2: run, expect FAIL** — `pnpm exec vitest run --project int tests/int/alerts-collect.test.ts`.
- [ ] **Step 3: implement**.
- [ ] **Step 4: run, expect PASS**.
- [ ] **Step 5: commit** `feat(alerts): avvisi dalla lista dei desideri e dalle ricerche salvate`.

### Task 3: Una push al giorno

**Files:** `package.json` (`pnpm add web-push` e `pnpm add -D @types/web-push`), create `src/lib/server/alerts/push.ts`, `src/lib/alerts/push-text.ts`; tests `tests/unit/alerts/push-text.test.ts`, `tests/int/alerts-push.test.ts`.

**Interfaces — Consumes:** Task 1. **Produces:**
- `pushText(locale: string, counts: { wishlist: number; searches: number }): { title: string; body: string }` — in italiano «Tapped» / «2 carte sotto la tua soglia, 1 ricerca con carte nuove» (singolari «1 carta sotto la tua soglia», «2 ricerche con carte nuove»); in inglese «2 cards below your threshold, 1 search with new cards»; ogni altra lingua → inglese. Testo proprio del modulo (il passo gira fuori dall'app), non Paraglide *(nostra scelta)*.
- `type PushSender = (subscription: { endpoint: string; keys: { p256dh: string; auth: string } }, payload: string) => Promise<{ statusCode: number }>`; `webPushSender(vapid: { publicKey; privateKey; subject }): PushSender` (con `web-push`, TTL 24 ore).
- `sendDailyPushes(sql, today: string, send: PushSender | null): Promise<{ users: number; sent: number; removed: number }>` — `send = null` (niente chiavi) → `{ 0, 0, 0 }` senza leggere niente; per ogni utente con avvisi **non letti** creati da quando ha avuto l'ultima push e `last_push_on` diverso da `today`: i conteggi per tipo dei non letti nuovi, una push a ogni sua iscrizione con payload JSON `{ title, body, url: '/<locale>/notifications' }`, poi `last_push_on = today` se almeno una è partita; risposta 404/410 → iscrizione cancellata; altri errori → la si lascia e si va avanti.

- [ ] **Step 1: failing tests** — unit `pushText` per it/en, singolari e plurali, solo un tipo, lingua sconosciuta. Int con un `send` finto: un utente con 2 avvisi non letti e due dispositivi → 2 invii, `last_push_on = today`; secondo giro lo stesso giorno → nessun invio; il giorno dopo senza avvisi nuovi → nessun invio; un dispositivo 410 e uno 500 → il primo cancellato, il secondo resta, un altro utente riceve lo stesso; `send = null` → nessun invio e nessuna scrittura; avvisi già letti → nessuna push.
- [ ] **Step 2: run, expect FAIL** — `pnpm exec vitest run --project unit tests/unit/alerts/` e `pnpm exec vitest run --project int tests/int/alerts-push.test.ts`.
- [ ] **Step 3: implement**.
- [ ] **Step 4: run, expect PASS**.
- [ ] **Step 5: commit** `feat(alerts): una push al giorno con il riepilogo`.

### Task 4: Il passo notturno degli avvisi

**Files:** create `worker/alerts.ts`, `src/lib/server/alerts/run-alerts.ts`; modify `src/lib/server/prices/run-prices.ts` (tolti `checkWishlist` e `checkSavedSearches` e le loro dipendenze), `deploy/crontab`, `deploy/docker-compose.prod.yml` (variabili VAPID per `app` e `worker`), `.env.example`, `docs/deploy.md` (sezione «Avvisi e notifiche push»: come generare le chiavi con `npx web-push generate-vapid-keys`, cosa succede senza), `deploy/Dockerfile` se servono cartelle nuove; `package.json` (script `alerts`); tests `tests/int/run-alerts.test.ts`, `tests/int/run-prices.test.ts`, `tests/unit/deploy/image-files.test.ts`.

**Interfaces — Consumes:** `checkWishlist` (F), `checkSavedSearches` (G), Task 2, Task 3. **Produces:** `runAlerts({ db, sql, today, now?, send })`: nell'ordine `checkWishlist`, `checkSavedSearches`, `collectNotifications`, `sendDailyPushes`, `purgeNotifications`; ognuno con il proprio `.catch` che scrive nel log, così un errore non ferma i successivi; restituisce un riepilogo. `worker/alerts.ts` legge `DATABASE_URL` e le tre variabili VAPID da `process.env`. Crontab: `0 5 * * * node /app/worker/prices.ts; node /app/worker/alerts.ts` (il passo parte quando i prezzi finiscono, qualunque sia il loro esito).

- [ ] **Step 1: failing tests** — `run-alerts.test.ts`: con una soglia scattabile e una ricerca con carte nuove → due avvisi e una push (sender finto); se `checkWishlist` lancia (dipendenza iniettata), gli altri passi girano lo stesso; rilancio → niente di doppio. `run-prices.test.ts`: i test di F e G che controllavano `deps.wishlist` e `deps.savedSearches` si spostano qui; `runPrices` non li chiama più. Il test dell'immagine passa.
- [ ] **Step 2: run, expect FAIL** — `pnpm exec vitest run --project int tests/int/run-alerts.test.ts tests/int/run-prices.test.ts`.
- [ ] **Step 3: implement** — più crontab, compose, `.env.example`, `deploy.md`.
- [ ] **Step 4: run, expect PASS**; `pnpm exec vitest run --project unit tests/unit/deploy/`.
- [ ] **Step 5: commit** `feat(alerts): passo notturno degli avvisi dopo i prezzi`.

### Task 5: La campanella e `/notifications`

**Files:** `src/routes/+layout.server.ts` (`unreadAlerts` per chi ha un account), `src/routes/+layout.svelte`, create `src/lib/ui/AlertBell.svelte`, `src/routes/notifications/+page.server.ts`, `+page.svelte`; `messages/*.json`; tests `tests/int/notifications-page.test.ts`, `tests/int/permissions.test.ts` (`notifications` nei `DIRS`, riga `own`), `tests/unit/ui/alert-bell.test.ts`.

**Interfaces — Consumes:** Task 1. **Produces:** `badgeText(count: number): string | null` in `src/lib/ui/alert-bell.ts` (0 → null, 1–9 → «n», oltre → «9+»); `layout.load` → `unreadAlerts: number` (0 senza account). `/notifications` `load` (`requireUser`, `private, no-store`): gli avvisi (al più 100, i più recenti in alto), **poi** `markAllRead`; la pagina mostra come «nuovi» quelli che erano non letti.

Campanella: a sinistra del menu utente, un link a `/notifications` con un'icona a campana SVG, `aria-label` «Avvisi» o «Avvisi: 3 non letti», e il bollino con `badgeText`. Pagina: titolo «Avvisi»; ogni avviso con data e link: lista dei desideri «Lightning Bolt: 1,80 € su CardTrader, sotto la tua soglia» → `/wishlist`; ricerca «3 nuove carte per Draghi rossi» con l'elenco delle carte (link alle loro pagine) → link alla ricerca; vuota: «Nessun avviso.»; in fondo «Gli avvisi restano 90 giorni.» e il link alle impostazioni dell'account.

- [ ] **Step 1: failing tests** — unit `badgeText(0) === null`, `(3) === '3'`, `(10) === '9+'`. Int: `layout.load` con 2 non letti → 2; `/notifications` restituisce gli avvisi con `unread: true` e dopo il caricamento `unreadCount` è 0; un altro utente non vede gli avvisi; senza account → login. Permessi: la riga della pagina.
- [ ] **Step 2: run, expect FAIL** — `pnpm exec vitest run --project unit tests/unit/ui/alert-bell.test.ts` e `pnpm exec vitest run --project int tests/int/notifications-page.test.ts tests/int/permissions.test.ts`.
- [ ] **Step 3: implement**.
- [ ] **Step 4: run, expect PASS**; `pnpm check`.
- [ ] **Step 5: commit** `feat(alerts): campanella e pagina degli avvisi`.

### Task 6: Push dal browser, sito installabile, impostazioni

**Files:** create `src/service-worker.ts`, `static/manifest.webmanifest`, `static/icons/icon-192.png`, `icon-512.png`, `icon-maskable-512.png` (dalla favicon, con uno script usa-e-getta che usa il Chromium di Playwright per disegnare l'SVG e salvarlo in PNG; il marchio nella maschera sta nel cerchio centrale dell'80%), `src/app.html` (`<link rel="manifest">`, `<meta name="theme-color" content="#141417">`), create `src/routes/api/me/push/+server.ts` (`PUT`, `DELETE`), `src/lib/ui/PushToggle.svelte`, `src/lib/ui/push-support.ts`; modify `src/routes/account/+page.server.ts` (`pushKey` da `VAPID_PUBLIC_KEY`, `alertSettings`; azione `alerts`), `+page.svelte` (sezione «Avvisi»), `src/lib/server/api/me.ts` (`savePushApi`, `deletePushApi`); `messages/*.json` (testi e privacy `privacy_push`); tests `tests/unit/ui/push-support.test.ts`, `tests/int/api-me.test.ts`, `tests/int/account-alerts.test.ts`, `tests/int/permissions.test.ts`.

**Interfaces — Consumes:** Task 1. **Produces:**
- `pushSupport(env: { hasServiceWorker: boolean; hasPushManager: boolean; userAgent: string; standalone: boolean }): 'ok' | 'ios-home' | 'unsupported'` — Safari su iPhone/iPad non in modalità standalone → `'ios-home'`.
- `PUT /api/me/push` `{ endpoint, keys: { p256dh, auth }, locale }` → 200; `DELETE /api/me/push` con `endpoint` nella query → 200/404. Endpoint solo `https://`, lunghezze limitate (2000 / 200).
- Service worker: `push` → `showNotification(title, { body, icon: '/icons/icon-192.png', data: { url } })`; `notificationclick` → chiude e apre (o mette a fuoco) `url`. Nessun `fetch` handler, nessuna cache.
- Account, sezione «Avvisi» prima di «Ricerche salvate»: due interruttori («Soglie della lista dei desideri», «Carte nuove delle ricerche salvate») con un `form` `?/alerts`; il riquadro push: senza `pushKey` niente; `pushSupport` `'ios-home'` → «Su iPhone le notifiche arrivano solo dal sito aggiunto alla schermata Home: tocca «Condividi», poi «Aggiungi alla schermata Home».»; `'unsupported'` → «Questo browser non riceve notifiche.»; altrimenti «Attiva le notifiche su questo dispositivo» → **solo al clic** `Notification.requestPermission()`, `registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })`, `PUT`; attive → «Disattiva su questo dispositivo» (`unsubscribe` + `DELETE`); permesso negato → lo dice. Sotto: «Al massimo una notifica al giorno, con un riepilogo.»
- Privacy: `privacy_push` (titolo e testo): si salva l'indirizzo dell'iscrizione e le sue chiavi, per dispositivo, finché non le disattivi o il servizio le dichiara scadute; le consegna il servizio del browser (Google, Apple, Mozilla), **cifrate**: non può leggerle.

- [ ] **Step 1: failing tests** — unit `pushSupport`: Safari iPhone non standalone → `'ios-home'`, standalone → `'ok'`, senza `PushManager` → `'unsupported'`, Chrome Android → `'ok'`. Int API: salvataggio, endpoint `http://` → 400, cancellazione di un endpoint di un altro → 404; permessi delle due rotte. Int account: `load` con `pushKey: null` senza variabile, con la variabile la chiave; azione `alerts` spegne le soglie e `alertSettings` lo dice.
- [ ] **Step 2: run, expect FAIL** — `pnpm exec vitest run --project unit tests/unit/ui/push-support.test.ts` e `pnpm exec vitest run --project int tests/int/api-me.test.ts tests/int/account-alerts.test.ts tests/int/permissions.test.ts`.
- [ ] **Step 3: implement** — più icone, manifest, service worker, testi.
- [ ] **Step 4: run, expect PASS**; `pnpm check`; `pnpm build` (il service worker deve compilare).
- [ ] **Step 5: commit** `feat(alerts): notifiche push dal browser, sito installabile, impostazioni`.

### Task 7: Dal principio alla fine

**Files:** create `tests/e2e/alerts.spec.ts`.

- [ ] **Step 1: e2e** (utente finto): dopo aver creato direttamente nel database un avviso per l'utente (helper come in `global-setup`), la campanella dice «Avvisi: 1 non letto» con il bollino «1»; `/notifications` mostra l'avviso; tornando alla home il bollino non c'è più. Nell'account la sezione «Avvisi» spegne «Soglie della lista dei desideri» e dopo il ricaricamento resta spento. `/manifest.webmanifest` risponde con `name: 'Tapped'` e tre icone; `/service-worker.js` risponde. Senza chiavi VAPID il pulsante delle push non c'è.
- [ ] **Step 2: run** — `pnpm exec playwright test tests/e2e/alerts.spec.ts`; correggere ciò che trova.
- [ ] **Step 3: verify** — `pnpm check`, `pnpm lint`, `pnpm test`, `pnpm test:int`, tutta la suite e2e; controllo a occhio di intestazione, `/notifications` e account a 1280 e 375 px.
- [ ] **Step 4: commit** `test(alerts): campanella, pagina degli avvisi, impostazioni`.
