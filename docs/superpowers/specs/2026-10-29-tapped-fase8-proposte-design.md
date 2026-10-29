# Tapped — Fase 8: proposte e segnalazioni

- **Data:** 2026-10-29
- **Stato:** il proprietario ha scelto di ricevere le proposte **in Tapped** (non su Discord né su GitHub), con una
  pagina riservata a lui. Il resto è deciso in autonomia.
- **Base:** fasi 1–7. Qui si descrive solo ciò che si aggiunge.

## 1. Obiettivo

Chi usa Tapped può mandare un'idea, segnalare un problema o scrivere altro, anche senza account. Il proprietario le
legge in una pagina che vede solo lui, le segna come lette o fatte e le cancella. Nessun servizio esterno: i messaggi
restano nel database di Tapped.

## 2. Decisioni chiave

| Tema | Decisione |
|---|---|
| Chi scrive | Chiunque, anche senza accesso. Con l'accesso si collega l'account (il proprietario vede il nome visibile) |
| Cosa | Tipo (idea, problema, altro), testo (fino a 2.000 caratteri), contatto facoltativo (fino a 200), la pagina da cui si arriva |
| Spam | Limite in memoria: 5 invii per IP all'ora. Un campo nascosto che le persone non vedono: chi lo compila (un bot) riceve il «grazie» ma il messaggio non si salva. Niente captcha |
| Privacy | Nessun indirizzo IP salvato. Scadenza: 12 mesi, con la pulizia notturna. Cancellati con l'account; nell'export dei dati dell'utente |
| Proprietario | Variabile `ADMIN_ACCOUNTS`: elenco `provider:id` degli account di accesso (per esempio `google:1234…`). Stabile e impostabile anche nei test, a differenza dell'id utente che genera il database |
| Pagina riservata | `/admin/feedback`: a chi non è amministratore (anche senza accesso) risponde 404, come una pagina che non esiste |
| Ingressi | «Proponi un'idea» nel footer di ogni pagina; «Qualcosa non torna? Segnalalo» nelle note di `/buy` e della versione budget, con il tipo «problema» già scelto |

## 3. Dati

Tabella `feedback`:

| Colonna | Tipo |
|---|---|
| `id` | serial, chiave |
| `created_at` | timestamptz, default ora |
| `kind` | text: `idea`, `problem`, `other` |
| `message` | text, 1–2.000 caratteri |
| `contact` | text, facoltativo, fino a 200 |
| `page` | text, facoltativo: un percorso del sito (comincia con `/`, non con `//`), fino a 300 |
| `locale` | text: `it` o `en` |
| `user_id` | uuid, facoltativo, verso `users` con `ON DELETE CASCADE` |
| `status` | text: `new` (di partenza), `read`, `done` |

Indice su `created_at`.

## 4. La pagina `/feedback`

- Form: tipo (radio), testo, contatto facoltativo con la nota «solo se vuoi una risposta», la pagina di provenienza
  nascosta (dal parametro `from`, accettata solo se è un percorso del sito), il campo esca nascosto.
- `?kind=problem&from=/it/buy` precompila tipo e provenienza.
- Dopo l'invio, la pagina ringrazia e offre di tornare da dove si veniva.
- Errori: testo vuoto o troppo lungo, contatto troppo lungo, troppi invii (429).

## 5. La pagina riservata

- `/admin/feedback`: in alto i numeri del sito (utenti, deck, collezioni, proposte nuove), poi le proposte, dalla più
  recente, al massimo 200 per vista; filtro «nuove» (di partenza) o «tutte».
- Per ogni proposta: data, tipo, stato, testo, contatto, pagina di provenienza (link), lingua, nome dell'utente se
  c'è. Azioni: segna letta, fatta, di nuovo nuova; cancella.
- Dalla pagina Account, l'amministratore ha il link alla pagina riservata.

## 6. Moduli

| Modulo | Cosa fa |
|---|---|
| `src/lib/server/feedback/repo.ts` | Validazione, salvataggio, elenco, cambio di stato, cancellazione, numeri, scadenza |
| `src/lib/server/auth/admin.ts` | `isAdmin(db, userId)` da `ADMIN_ACCOUNTS` |
| `src/routes/feedback/` | Pagina e invio |
| `src/routes/admin/feedback/` | Pagina riservata e azioni |

## 7. Fuori ambito

- Bacheca pubblica con i voti, risposte dal sito, notifiche al proprietario (email o Discord).
- Allegati e screenshot.
