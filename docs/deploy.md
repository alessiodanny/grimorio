# Deploy di Tapped

Guida passo passo per mettere Tapped in produzione su un VPS (spec §9). Lo stack è definito in
`deploy/docker-compose.prod.yml` e ha quattro servizi:

| Servizio   | Immagine                          | Cosa fa                                                                                                     |
| ---------- | --------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `app`      | `ghcr.io/<owner>/tapped`        | applica le migrazioni Drizzle, poi avvia SvelteKit (`node deploy/start.ts`)                                 |
| `worker`   | la stessa immagine di `app`       | `supercronic` esegue `deploy/crontab`: backup 03:30, import Scryfall 04:00, prezzi 05:00 (UTC)              |
| `postgres` | `postgres:17`                     | database, volume `pgdata`                                                                                   |
| `caddy`    | `caddy:2`                         | HTTPS, compressione, reverse proxy verso `app:3000`; accetta solo gli IP di Cloudflare (altrimenti 403)     |

Il flusso: `git push` su `main` → CI (`.github/workflows/ci.yml`) → se verde, `deploy.yml` costruisce l'immagine,
la pubblica su GitHub Container Registry (`:<sha>` e `:latest`) e aggiorna il VPS via SSH.

## 1. Creare il VPS

1. Crea un server con circa **8 GB di RAM**, Ubuntu 24.04 LTS, architettura **Arm64**: Hetzner CAX21 (4 vCPU
   Ampere, 8 GB, 80 GB di disco). L'immagine è costruita per `linux/arm64` (`platforms` in `deploy.yml`); per un
   server x86_64 rimetti `linux/amd64` lì, il `Dockerfile` va bene per entrambe. Aggiungi la tua chiave SSH alla
   creazione. Non serve un Volume: il database occupa circa 2,5 GB nel volume Docker `pgdata` sul disco del server
   e i backup vanno sull'object storage. Se un giorno il disco non bastasse, si aggiunge un Volume e ci si spostano
   i dati di Docker.
2. Firewall del provider: apri solo `22/tcp`, `80/tcp` e `443/tcp`. Postgres non pubblica nessuna porta.
3. Collegati come root e crea l'utente di deploy:

   ```bash
   adduser --disabled-password --gecos "" deploy
   install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
   ```

4. Genera **sul tuo computer** una chiave dedicata al deploy (senza passphrase, serve alla CI) e autorizzala:

   ```bash
   ssh-keygen -t ed25519 -f tapped_deploy -C "tapped-ci" -N ""
   ```

   Incolla il contenuto di `tapped_deploy.pub` in `/home/deploy/.ssh/authorized_keys` sul VPS (modo `600`, proprietario `deploy`).
   Il file `tapped_deploy` (privato) andrà nei segreti di GitHub, poi cancellalo dal tuo computer.

## 2. Installare Docker

```bash
curl -fsSL https://get.docker.com | sh
usermod -aG docker deploy
```

Verifica con `su - deploy -c "docker compose version"`. Consigliati: aggiornamenti di sicurezza automatici
(`apt install unattended-upgrades`) e login SSH solo con chiave (`PasswordAuthentication no`).

## 3. DNS e Cloudflare

1. Aggiungi il dominio a Cloudflare (piano gratuito) e usa i suoi nameserver.
2. Crea **solo** un record `A` (niente `AAAA`) per il nome del sito, per esempio `tapped.example.com`, che punta
   all'IP del VPS, con la nuvola **arancione** (proxied). Cloudflare serve comunque IPv6 ai visitatori; il tratto
   Cloudflare → VPS resta IPv4. Un record `AAAA` farebbe passare le connessioni per il proxy userland di Docker, che sulla
   rete IPv4 di Compose mostra a Caddy l'IP del gateway (172.x) invece di quello di Cloudflare: Caddy risponderebbe 403 a
   ogni richiesta. (Alternativa avanzata, non testata: abilitare IPv6 sul demone Docker e sulla rete di Compose.)
3. **SSL/TLS → Overview**: modalità **Full (strict)**. Attiva anche **Always Use HTTPS**.
4. Il VPS accetta solo connessioni dagli IP di Cloudflare, quindi `CF-Connecting-IP` è affidabile: Caddy lo passa all'app
   in `X-Forwarded-For` e adapter-node ne ricava l'IP del client (`getClientAddress()`, usato dal rate limit).
   Il certificato dell'origine lo ottiene Caddy da Let's Encrypt al primo avvio. Se l'emissione fallisce dietro al proxy
   (`docker compose logs caddy` mostra errori ACME), metti per qualche minuto il record su **DNS only** (nuvola grigia),
   riavvia `caddy`, aspetta `certificate obtained successfully` nei log e riattiva il proxy. In alternativa usa un
   certificato Cloudflare Origin CA.
5. Cache: crea una regola (Rules → Cache Rules) che mette in cache gli asset statici (`/_app/immutable/*`), le pagine
   set e la guida alla sintassi. **Non** mettere in cache le ricerche né `/api/*`.
   **Con gli account (fase 4)** ogni pagina HTML può mostrare il nome di chi è entrato: la regola delle pagine deve
   rispettare le intestazioni dell'origine (Edge TTL: *Use cache-control header if present*, mai un TTL forzato) e, per
   sicurezza, escludere le richieste con il cookie `tapped_session` (condizione *Cookie contains `tapped_session`* →
   *Bypass cache*). Con una sessione l'app risponde già `Cache-Control: private, no-store`; un TTL forzato da Cloudflare
   la scavalcherebbe e servirebbe a tutti la pagina di un utente.

## 4. Segreti e variabili su GitHub

Repository → Settings → Secrets and variables → Actions:

| Nome                                    | Tipo      | Valore                                                                                          |
| --------------------------------------- | --------- | ----------------------------------------------------------------------------------------------- |
| `DEPLOY_HOST`                           | secret    | IP o host del VPS                                                                               |
| `DEPLOY_USER`                           | secret    | `deploy`                                                                                        |
| `DEPLOY_KEY`                            | secret    | contenuto del file privato `tapped_deploy` (intero, con le righe `BEGIN`/`END`)               |
| `DEPLOY_KNOWN_HOSTS`                    | secret    | **obbligatorio**: la chiave del server, verificata (vedi sotto); senza, il deploy si ferma con un errore |
| `DEPLOY_PATH`                           | variable  | facoltativo, cartella sul VPS (default `/opt/tapped`)                                         |
| `SCRYFALL_CONTACT`                      | variable  | già usata dalla CI notturna (`nightly-compat.yml`)                                              |

Per `DEPLOY_KNOWN_HOSTS`, dal tuo computer: `ssh-keyscan -t ed25519 <host>` stampa una riga `<host> ssh-ed25519 AAAA...`.
Prima di incollarla nel segreto confronta l'impronta con quella vera, letta sul VPS dalla console del provider o dalla prima
connessione SSH già verificata: `ssh-keyscan -t ed25519 <host> | ssh-keygen -lf -` in locale deve dare lo stesso
`SHA256:...` di `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` sul server. La CI non legge mai la chiave al volo: se
il server viene ricreato (nuova chiave), aggiorna il segreto, altrimenti il deploy fallisce su `Host key verification failed`.

`GITHUB_TOKEN` basta per pubblicare l'immagine su `ghcr.io`: non serve altro. Il workflow `deploy.yml` parte da solo dopo
una CI verde su `main`.

## 5. Preparare il VPS

Come root:

```bash
mkdir -p /opt/tapped/deploy && chown -R deploy:deploy /opt/tapped   # se hai cambiato DEPLOY_PATH, usa quello
```

Il deploy copia ogni volta `compose`, `Caddyfile`, ecc. dalla cartella `deploy/` del repository. L'unico file che
**non** è nel repository, e che crei una volta a mano, è `deploy/.env`. Partendo da `deploy/.env.example`:

```bash
# dal tuo computer, nel repository
scp deploy/.env.example deploy@<IP>:/opt/tapped/deploy/.env
# sul VPS
nano /opt/tapped/deploy/.env && chmod 600 /opt/tapped/deploy/.env
```

Variabili da impostare (l'elenco completo, commentato, è in `deploy/.env.example`):

- `IMAGE`: `ghcr.io/<owner minuscolo>/tapped`.
- `SITE_DOMAIN`: il nome del sito; `EXTRA_ALLOWED_RANGES` **vuoto**.
- `POSTGRES_PASSWORD`: `openssl rand -hex 24` (solo lettere e cifre, finisce in un URL).
- `SCRYFALL_CONTACT`: la tua email o un URL (Scryfall lo richiede nello User-Agent).
- `HEALTHCHECK_URL`: vedi il punto 7.
- `CARDTRADER_TOKEN`: il token dell'API CardTrader (vedi "Prezzi" sotto). Facoltativo: senza, il job dei prezzi salta
  CardTrader e il sito usa solo i prezzi Cardmarket e Scryfall.
- `PRICES_HEALTHCHECK_URL`, `CARDMARKET_AFFILIATE_PARAMS`, `CARDTRADER_AFFILIATE_PARAMS`: facoltative, vedi "Prezzi".
- `ANTHROPIC_API_KEY` e le `NL_*`: facoltative, vedi "Ricerca in linguaggio naturale".
- `S3_*`: bucket e chiavi dell'object storage per i backup (R2, Backblaze B2, Hetzner Object Storage, Wasabi...).
  Crea il bucket a mano e usa una chiave limitata a quel bucket.

Se il pacchetto `tapped` su ghcr.io è **privato** (lo è per default), il VPS deve poter scaricarlo, una volta sola:
crea un Personal Access Token (classic) con il solo permesso `read:packages` e, come `deploy`,
`echo <TOKEN> | docker login ghcr.io -u <tuo-utente-github> --password-stdin`.

## 6. Primo deploy e primo import

1. Fai il push su `main`. Dopo la CI verde parte `deploy.yml`: build dell'immagine, `scp` della cartella `deploy/`,
   `docker compose pull`, `up -d`. Segui la run su GitHub (tab Actions). A ogni deploy il workflow scrive il tag
   dell'immagine (lo sha del commit) in `IMAGE_TAG=` dentro `deploy/.env` sul VPS: ogni `docker compose ... up -d` lanciato
   a mano dopo resta quindi sull'ultima immagine distribuita, mai su un `:latest` vecchio. Prima del primo deploy `IMAGE_TAG`
   è vuoto e Compose rifiuta di partire: è voluto.
2. Sul VPS controlla che i quattro servizi siano su:

   ```bash
   cd /opt/tapped
   docker compose -f deploy/docker-compose.prod.yml ps
   docker compose -f deploy/docker-compose.prod.yml logs app | tail   # "migrations applied", "Listening on ..."
   ```

   Il database è vuoto, quindi `https://<sito>/en` risponde 200 ma le ricerche rispondono 503 «Dati in caricamento».

3. **Lancia subito il primo import** (non aspettare le 04:00); richiede 2-3 minuti e scarica circa 500 MB da Scryfall:

   ```bash
   docker compose -f deploy/docker-compose.prod.yml exec worker node worker/import.ts
   ```

   Deve finire con exit code 0 e una riga `{"status":"succeeded","counts":{...}}`. L'app ricarica l'indice da sola
   (NOTIFY di Postgres), senza riavvii. Lo stesso comando serve ogni volta che una migrazione aggiunge colonne popolate
   dall'import (la 0003 ha aggiunto `printings.booster`, falso di default finché non si rifà l'import).

4. Prova: `curl -s "https://<sito>/api/search?q=t:goblin"` restituisce risultati; `curl -s https://<sito>/api/health` → `{"status":"ok"}`.
5. **Primo giro dei prezzi** (non aspettare le 05:00). Cardmarket richiede pochi secondi; CardTrader, se c'è il token,
   da 20 minuti a un'ora e mezza e circa 10 GB scaricati. Lancialo in background e segui l'avanzamento nel log
   ("CardTrader: espansione N di 797"):

   ```bash
   docker compose -f deploy/docker-compose.prod.yml exec -d worker sh -c 'node worker/prices.ts > /tmp/prices.log 2>&1'
   docker compose -f deploy/docker-compose.prod.yml exec worker tail -f /tmp/prices.log
   ```

   L'ultima riga è il risultato: `"cardmarket":{"status":"succeeded",...}` e lo stesso per `cardtrader`.
6. **Verifica prestazioni** (vedi sotto): misura il p95 della ricerca sull'indice reale, su questo hardware.

### Prezzi

Il job `worker/prices.ts` gira alle 05:00 UTC, dopo l'import, e legge due fonti indipendenti: se una fallisce, l'altra
viene salvata e i prezzi del giorno prima restano.

- **Cardmarket:** la price guide pubblica (`price_guide_1.json`, circa 26 MB al giorno). Nessuna configurazione.
- **CardTrader:** l'API ufficiale con `CARDTRADER_TOKEN`.
  1. Il token si crea dalle impostazioni del profilo CardTrader (sezione API). Trattalo come una password: va solo nel
     `.env` del VPS.
  2. Imposta la valuta dell'account CardTrader in **EUR**: i prezzi arrivano nella valuta dell'account, e con un'altra
     valuta la fonte fallisce con "La valuta dell'account CardTrader è …".
  3. Prima del lancio chiedi a CardTrader, per scritto, se mostrare e conservare i loro prezzi su un sito pubblico è
     consentito. Cita il volume: circa 7.800 richieste e **10 GB scaricati ogni notte** (797 espansioni, 6 in
     parallelo, al massimo 8 richieste al secondo).
  4. Se CardTrader non lo consente, togli `CARDTRADER_TOKEN` dal `.env` e rilancia `up -d`: dal giorno dopo la fonte
     risulta `skipped` e la pagina carta mostra "Nessuna offerta" per CardTrader. Per cancellare anche i prezzi già
     salvati: `TRUNCATE cardtrader_prices_current, cardtrader_blueprints, cardtrader_price_history;`.
- **Healthcheck:** un check **Tapped prices** (periodo 1 giorno, grace 26 ore) con l'URL in `PRICES_HEALTHCHECK_URL`. Il
  job lo chiama se entrambe le fonti riescono e su `<URL>/fail` se una fallisce.
- **Affiliazione:** `CARDMARKET_AFFILIATE_PARAMS` e `CARDTRADER_AFFILIATE_PARAMS` (per esempio `referrer=tapped`, i
  parametri che ti danno i programmi di affiliazione) vengono aggiunti così come sono ai link "Compra" della pagina carta,
  che diventano `rel="sponsored"`. Vuote, i link sono normali.
- **Storico:** ogni cambiamento resta 12 mesi, poi un valore a settimana; la compattazione gira con il job. Il primo
  giorno occupa circa 40 MB, i successivi solo i prezzi cambiati.
- **Ottimizzatore d'acquisto (fase 5):** lo stesso giro CardTrader salva anche le offerte dei venditori UE
  (`cardtrader_offers`, qualche milione di righe, ~500 MB, riscritta ogni notte e **non** nei backup) e i venditori
  (`cardtrader_sellers`). Dopo i prezzi legge i metodi di spedizione di al massimo **3.000 venditori a notte** (quelli
  mai letti o letti da più di 7 giorni, ~6 minuti): la prima volta servono alcune notti per averli tutti, e intanto
  l'ottimizzatore ignora i venditori senza spedizioni (la pagina lo dice). I conteggi nel risultato del job: `offers`,
  `sellers`, `shipping_read`, `shipping_failed`. Un errore sulle spedizioni non fa fallire il job. I costi di spedizione
  sono quelli verso il paese dell'account CardTrader del token: lascia l'account in **Italia**. Se togli CardTrader,
  svuota anche queste: `TRUNCATE cardtrader_offers, cardtrader_sellers;`.
#### Storico prezzi da MTGJSON

Lo storico Cardmarket del sito parte dal 28 ottobre 2026. Il comando `worker/backfill-mtgjson.ts` lo riempie **una volta
sola** con il trend Cardmarket dei giorni precedenti, preso da [MTGJSON](https://mtgjson.com) (spec fase 10 §3).
MTGJSON tiene solo gli ultimi **90 giorni** e la finestra avanza ogni giorno: ogni giorno di attesa toglie il giorno più
vecchio, e da fine gennaio 2027 non resterebbe niente prima del 28 ottobre. Per questo il file dei prezzi si scarica
appena possibile e si conserva, anche se il comando si lancia più tardi.

1. Scarica i file sul VPS e controllali (`sha256sum -c` deve stampare `OK`):

   ```bash
   mkdir -p /opt/tapped/mtgjson && cd /opt/tapped/mtgjson
   for f in AllPrices AllIdentifiers; do
     curl -fLO "https://mtgjson.com/api/v5/$f.json.gz" && curl -fLO "https://mtgjson.com/api/v5/$f.json.gz.sha256"
     echo "$(cat $f.json.gz.sha256)  $f.json.gz" | sha256sum -c
   done
   mv AllPrices.json.gz "AllPrices-$(date -u +%F).json.gz"
   ```

   `AllIdentifiers` si può anche scaricare più tardi, al momento di lanciare il comando: gli `uuid` di MTGJSON non
   cambiano. La cartella arriva nel container `worker` in sola lettura come `/data/mtgjson` (`MTGJSON_DIR` nel `.env`
   per usarne un'altra).

   Lancia il comando **fuori dalla finestra dei job notturni** (03:30–07:00 UTC): scrive in una transazione che resta
   aperta qualche minuto, e il job dei prezzi del primo del mese deve poter creare la partizione nuova della stessa
   tabella.

2. Prima la sola verifica, che non scrive niente:

   ```bash
   cd /opt/tapped
   docker compose -f deploy/docker-compose.prod.yml exec worker node /app/worker/backfill-mtgjson.ts --check \
     --prices /data/mtgjson/AllPrices-<data>.json.gz --identifiers /data/mtgjson/AllIdentifiers.json.gz
   ```

   Confronta il prezzo Cardmarket di MTGJSON con il nostro trend nei giorni in comune, su almeno 1.000 prodotti. Stampa
   quanti prodotti scriverebbe, quanti non trovano una stampa nostra, quanti non hanno nessuno storico nostro (saltati),
   i conflitti e la differenza mediana. Il foil si verifica a parte contro il nostro trend foil: se i prodotti confrontabili
   sono meno di 1.000 i foil non si scrivono, e il risultato lo dice (`foilCheck.written`).

3. Poi lo stesso comando senza `--check`. Scrive in una sola transazione solo i giorni prima del nostro storico, e
   rilanciarlo non scrive niente di nuovo.

**Codice di uscita 2:** la verifica non è passata (pochi prodotti confrontabili, o differenza mediana oltre il 5%) e non è
stata scritta nessuna riga. Non forzare: conserva l'output e torna dal proprietario, perché vorrebbe dire mescolare nel
grafico due misure di prezzo diverse.

### Ricerca in linguaggio naturale

L'interruttore "Sintassi / Linguaggio naturale" compare solo se c'è `ANTHROPIC_API_KEY`: Claude traduce la frase in una
query, il motore la esegue. Senza chiave il sito funziona com'è.

1. Crea una **chiave API dedicata a Tapped** nella console Anthropic e mettila in `ANTHROPIC_API_KEY` nel `.env` del VPS,
   poi `docker compose -f deploy/docker-compose.prod.yml up -d` (ricrea `app`).
2. Imposta anche un **limite di spesa** sull'account o sul workspace nella console Anthropic: è l'ultima rete di
   sicurezza se il codice sbagliasse i conti.
3. Valori di default (lasciare vuote le variabili per usarli): modello `claude-haiku-5-5` con effort `low` (scelto con
   l'eval: 79/86 frasi traducibili giuste, 12/12 impossibili riconosciute, circa 0,00008 $ a frase), 10 traduzioni
   nuove l'ora per IP (`NL_RATE_LIMIT_PER_HOUR`), **1 $ al giorno** (`NL_DAILY_BUDGET_USD`): raggiunto il tetto la
   modalità si ferma fino alla mezzanotte UTC e la ricerca normale continua. Le frasi già tradotte (cache di 7 giorni)
   non costano e non contano nel limite.
4. Per cambiare modello: `NL_MODEL=claude-sonnet-5-5` (o `claude-opus-5-5`) e `up -d`. Prima conviene misurarlo in
   locale con `pnpm nl:eval --model <id>` (spende credito: qualche centesimo con Haiku, di più con gli altri).
5. Spesa e qualità si leggono dal registro (le frasi restano 180 giorni, senza IP):

   ```bash
   c="docker compose -f deploy/docker-compose.prod.yml"
   $c exec postgres psql -U tapped -d tapped -c "SELECT date_trunc('day', created_at) AS giorno, count(*), sum(cost_usd) FROM nl_requests GROUP BY 1 ORDER BY 1 DESC LIMIT 14"
   # frasi da guardare: query rifiutate dal parser o che non trovano nulla
   $c exec postgres psql -U tapped -d tapped -c "SELECT created_at, text, status, query, result_count FROM nl_requests WHERE status IN ('invalid','error') OR result_count = 0 ORDER BY id DESC LIMIT 30"
   ```

   Sono la base per migliorare il prompt (`src/lib/server/nl/prompt.ts`, `examples.ts`) e il set dell'eval.

- **Finestra notturna:** fra le 03:30 e le 06:45 UTC girano backup, import e prezzi. Evita di fare deploy in quella
  finestra: il riavvio del `worker` interrompe il job (la riga in `import_runs` resta `running`; il giro della notte dopo
  riparte da capo).

### Accesso con Google e Discord

"Accedi", i deck e la pagina account compaiono solo se c'è almeno un provider configurato; senza, il sito è quello di
prima. Si accede solo con Google o Discord: niente password e niente email (chiediamo solo id e nome dell'account).

**Google** (<https://console.cloud.google.com>):

1. Crea un progetto "Tapped", poi *API e servizi → Schermata consenso OAuth*: tipo **Esterno**, nome dell'app, email di
   assistenza, dominio `<SITE_DOMAIN>`, link alla privacy `https://<SITE_DOMAIN>/it/privacy`. Ambiti: solo **`openid`** e
   **`profile`** (niente email). Poi **Pubblica l'app**: in modalità "test" entrano solo gli utenti di prova. Con questi
   due ambiti Google non chiede la verifica dell'app.
2. *Credenziali → Crea credenziali → ID client OAuth*, tipo **Applicazione web**, URI di reindirizzamento autorizzato
   `https://<SITE_DOMAIN>/auth/google/callback` (esatto, senza `/it` o `/en`).
3. Copia ID e segreto in `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` nel `.env` del VPS.

**Discord** (<https://discord.com/developers/applications>):

1. *New Application* "Tapped", poi *OAuth2*: aggiungi il redirect `https://<SITE_DOMAIN>/auth/discord/callback`.
2. Copia *Client ID* e *Client Secret* (*Reset Secret* se serve) in `DISCORD_CLIENT_ID` e `DISCORD_CLIENT_SECRET`.
   L'app chiede solo l'ambito `identify`; non serve un bot.

Poi `docker compose -f deploy/docker-compose.prod.yml up -d` (ricrea `app`). Gli URI di ritorno si costruiscono da
`PUBLIC_SITE_URL` (`https://<SITE_DOMAIN>`): devono coincidere carattere per carattere con quelli registrati.

**Per provare in locale** senza Google e Discord: `TAPPED_FAKE_OAUTH=1 pnpm dev` aggiunge un provider finto ("Continua
con Fake") che accetta qualunque nome. Mai in produzione: il compose non lo imposta.

**Moderazione dei deck pubblici:** nomi e descrizioni sono testo semplice (link non cliccabili). Per rendere privato un
deck inopportuno:

```bash
c="docker compose -f deploy/docker-compose.prod.yml"
$c exec postgres psql -U tapped -d tapped -c "UPDATE decks SET visibility = 'private' WHERE id = '<id dell'URL>'"
```

La pagina risponde subito 404; la sitemap si aggiorna entro un giorno (cache).

**Sessioni:** le scadute (30 giorni senza visite) le cancella il job notturno dei prezzi.

**Collezione:** si importa da file CSV (ManaBox, Archidekt, Deckbox, Dragon Shield, il nostro export o un CSV con
quantità e nome) o da liste di testo (Moxfield) fino a 10 MB: per questo l'`app` ha `BODY_SIZE_LIMIT: 11M` (il
default di adapter-node è 512 KB). I file si leggono in memoria e si scartano. Limiti per utente: 100.000 righe di
collezione, 30 import l'ora (insieme a quelli dei deck).

### Proposte e segnalazioni

Chiunque può scrivere da `/feedback` (link «Proponi un'idea» nel footer); le proposte restano nel database e le
legge il proprietario su `/admin/feedback`, che per tutti gli altri risponde 404. Il proprietario è l'account di
accesso indicato in `ADMIN_ACCOUNTS` (`deploy/.env`), nella forma `provider:id`, più d'uno separati da virgole.
L'id è quello del provider, non l'id dell'utente di Tapped; dopo il primo accesso si legge così:

```sh
docker compose -f deploy/docker-compose.prod.yml exec postgres \
  sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT a.provider, a.provider_user_id, u.display_name FROM accounts a JOIN users u ON u.id = a.user_id"'
```

Poi `ADMIN_ACCOUNTS=google:<id>` in `deploy/.env` e `docker compose -f deploy/docker-compose.prod.yml up -d app`. Dalla
pagina Account compare il link alla pagina riservata. Limite: 5 invii per IP all'ora (in memoria); le proposte più
vecchie di 12 mesi le cancella il job notturno dei prezzi.

### Verifica prestazioni

L'obiettivo della spec (§6.6) è **p95 < 20 ms** per ricerca lato server, cache esclusa, misurato sull'hardware di
produzione. La CI gira su runner condivisi più lenti e controlla solo soglie larghe (`TAPPED_P95_LIMIT_MS`: 60 ms per il
benchmark sintetico in `ci.yml`, 80 ms per l'indice reale in `nightly-compat.yml`), quindi la misura vera si fa qui, dopo il
primo import e dopo ogni modifica importante al motore di ricerca:

```bash
cd /opt/tapped
docker compose -f deploy/docker-compose.prod.yml run --rm --no-deps app node deploy/measure-p95.ts
```

Lo script (`deploy/measure-p95.ts`) apre un container temporaneo con la stessa immagine di `app`, carica l'indice da
Postgres in **sola lettura** come fa l'app e lancia 20 volte le 50 query del benchmark (`tests/bench/measure.ts`), senza
cache. Stampa p50, p95, massimo e le query più lente; esce con 1 se una query fallisce o se il p95 non è sotto i 20 ms.
Non tocca l'app in esecuzione, ma per una decina di secondi usa fino a circa 2,5 GB di RAM e un core: lancialo fuori dalla
finestra dell'import (04:00-04:15 UTC), quando l'app tiene in memoria due indici.

Annota ogni misura nel registro qui sotto (data, `IMAGE_TAG` da `deploy/.env`, valori stampati):

| Data | IMAGE_TAG | Carte | p50 (ms) | p95 (ms) | max (ms) | Note |
| ---- | --------- | ----- | -------- | -------- | -------- | ---- |
|      |           |       |          |          |          |      |

## 7. healthchecks.io

1. Crea un check **Tapped import**: periodo **1 giorno**, grace time **26 ore** (l'import gira alle 04:00 UTC).
2. Copia l'URL di ping in `HEALTHCHECK_URL` nel `.env` del VPS e rilancia `docker compose -f deploy/docker-compose.prod.yml up -d`
   (usa l'`IMAGE_TAG` già scritto nel `.env` dall'ultimo deploy).
   L'import chiama l'URL solo se finisce bene: se non arriva per più di 26 ore ricevi l'avviso.
3. Facoltativo: un secondo check **Tapped backup** (stessi tempi) con il suo URL in `BACKUP_HEALTHCHECK_URL`. `backup.sh`
   lo chiama a ogni backup riuscito e su `<URL>/fail` quando fallisce.

### Sito raggiungibile ed errori

healthchecks.io aspetta i ping, non controlla il sito. Per sapere quando il sito non risponde serve un monitor che lo
interroghi da fuori, per esempio UptimeRobot (piano gratuito):

1. Nuovo monitor **HTTP(s)** su `https://<SITE_DOMAIN>/api/health`, ogni **5 minuti**, avviso via email.
2. `/api/health` risponde 200 solo se l'app gira e Postgres risponde: copre app, database, Caddy e Cloudflare insieme.

Gli errori inattesi dell'app finiscono nel log con una riga `[error] <codice> <metodo> <percorso>` seguita dallo stack;
la pagina d'errore mostra lo stesso codice, così una segnalazione si ritrova subito:

```sh
docker compose -f deploy/docker-compose.prod.yml logs app | grep -A20 '\[error\] <codice>'
```

## 8. Backup e ripristino

`deploy/backup.sh` gira ogni notte alle 03:30 UTC dentro `worker`: `pg_dump -Fc` (formato compresso, senza i dati di
`cardtrader_offers`, che il job dei prezzi rigenera ogni notte), controlla che il file si
possa leggere con `pg_restore --list`, lo carica come `<S3_PREFIX>/tapped-<data>.dump` e cancella i backup più vecchi di
`BACKUP_RETENTION_DAYS` (14). Come client S3 usa **rclone**: un solo binario, parla con qualunque storage compatibile S3 solo
con variabili d'ambiente (nessun file di configurazione) e sa già cancellare per età (`--min-age`). Ogni errore termina lo
script con exit code ≠ 0, un messaggio nel log del worker e, se configurato, il ping `/fail`.

Prova a mano: `docker compose -f deploy/docker-compose.prod.yml exec worker /app/deploy/backup.sh`.

### Ripristinare da un backup

```bash
cd /opt/tapped
c="docker compose -f deploy/docker-compose.prod.yml"
$c stop app                                              # niente scritture durante il ripristino
$c exec worker /app/deploy/restore.sh                    # l'ultimo backup; oppure ... restore.sh tapped-20261027T033000Z.dump
$c up -d app                                             # riparte sull'IMAGE_TAG di deploy/.env, applica eventuali migrazioni, ricarica l'indice
```

Per elencare i backup apri il bucket dal pannello del provider.
Per **verificare** un backup senza toccare i dati in uso, ripristinalo in un database di prova:
`$c exec postgres createdb -U tapped prova` poi
`$c exec -e RESTORE_DATABASE_URL=postgres://tapped:<password>@postgres:5432/prova worker /app/deploy/restore.sh`.
Se il VPS è perso: ricrea tutto (punti 1-5), fai partire lo stack, poi ripristina come sopra invece di fare il primo import.
Dopo un ripristino le offerte dell'ottimizzatore sono vuote fino al giro dei prezzi successivo: per averle subito lancia il
job dei prezzi a mano (punto 6.5).

**Account cancellati e backup:** un utente che cancella l'account sparisce subito dal database, ma resta nei backup
fino alla loro scadenza (14 giorni, come dice la pagina privacy). Se ripristini un backup più vecchio di una
cancellazione, ripetila a mano: chiedi all'utente l'id che trova nel file scaricato dalla pagina account (o cerca il
suo provider) e cancella l'utente; provider, sessioni e deck se ne vanno in cascata:

```bash
$c exec postgres psql -U tapped -d tapped -c "DELETE FROM users WHERE id IN (SELECT user_id FROM accounts WHERE provider = '<google|discord>' AND provider_user_id = '<id>')"
```

## 9. Aggiornare l'elenco degli IP di Cloudflare

`deploy/cloudflare-ips.env` contiene gli intervalli pubblicati da Cloudflare (<https://www.cloudflare.com/ips-v4> e
<https://www.cloudflare.com/ips-v6>); Caddy li usa sia per accettare solo Cloudflare sia come proxy fidati. Cambiano di rado
(controlla ogni qualche mese, o se compaiono 403 inattesi). Per aggiornarli:

```bash
deploy/update-cloudflare-ips.sh        # riscrive deploy/cloudflare-ips.env
git diff deploy/cloudflare-ips.env     # controlla le differenze
git commit -am "chore(deploy): aggiorna gli IP di Cloudflare" && git push
```

Il deploy copia il file sul VPS; `up -d` ricrea il container `caddy` perché il suo ambiente è cambiato.

## 10. Aggiornare e tornare indietro

- **Aggiornare**: ogni push su `main` con CI verde fa tutto da solo.
- **Rollback**: ogni immagine è anche taggata col commit. Sul VPS cambia `IMAGE_TAG` in `deploy/.env` con lo sha del
  commit precedente e rilancia:

  ```bash
  cd /opt/tapped
  sed -i 's/^IMAGE_TAG=.*/IMAGE_TAG=<sha-del-commit-precedente>/' deploy/.env
  docker compose -f deploy/docker-compose.prod.yml up -d app worker
  ```

  (oppure rilancia il workflow `deploy` su un commit precedente, che riscrive `IMAGE_TAG`). Il prossimo deploy torna ad
  andare avanti e riscrive `IMAGE_TAG`. Le migrazioni Drizzle sono solo in avanti: se la versione da cui torni ne ha
  applicata una, ripristina anche il database da un backup (punto 8) o scrivi una migrazione correttiva.

## 11. Provare lo stack in locale

Si può far girare lo stesso stack sul proprio computer, in un progetto Compose separato, senza toccare il database di sviluppo:

```bash
cd deploy && cp .env.example .env   # SITE_DOMAIN=localhost, EXTRA_ALLOWED_RANGES=private_ranges,
                                    # IMAGE=tapped-prodtest, IMAGE_TAG=local, POSTGRES_PASSWORD=...
# docker-compose.build.yml (solo locale) costruisce l'immagine da questo checkout invece di scaricarla
docker compose -p tapped-prodtest -f docker-compose.prod.yml -f docker-compose.build.yml up -d --build
curl -sk https://localhost/en       # certificato interno di Caddy: -k
docker compose -p tapped-prodtest -f docker-compose.prod.yml exec worker node worker/import.ts
docker compose -p tapped-prodtest -f docker-compose.prod.yml down -v   # cancella anche i volumi
```

`EXTRA_ALLOWED_RANGES` serve solo qui, per far passare la rete interna di Docker nonostante il blocco Cloudflare: in
produzione deve restare vuoto.

## 12. Memoria dell'app

L'indice di ricerca vive nella memoria di `app`: con i dati Scryfall completi (circa 39 000 carte, 550 000 stampe) occupa
circa 600 MB di heap. Ogni notte, dopo l'import, l'app costruisce il nuovo indice mentre il vecchio risponde ancora alle
ricerche, quindi per qualche secondo ne tiene due: misurato in locale, la ricarica finisce solo con un heap massimo di almeno
~1,6 GB (con meno, Node termina con «JavaScript heap out of memory» e il container riparte senza indice fino al
caricamento successivo). Il limite predefinito di Node su una macchina da 8 GB è circa 2 GB: troppo vicino. Per questo
`docker-compose.prod.yml` imposta su `app`:

```yaml
NODE_OPTIONS: --max-old-space-size=4096
```

È un tetto, non una prenotazione: l'app usa quello che le serve (circa 1 GB a regime). Con 8 GB restano margini comodi per
Postgres, Caddy e il worker. Se i dati crescono molto o cambi taglia di VPS:

- controlla il consumo con `docker stats` (colonna `MEM USAGE` di `app`), soprattutto verso le 04:00-04:15 UTC;
- tieni il valore a circa il doppio del picco osservato e sotto la RAM libera della macchina meno ~2 GB per Postgres;
- per cambiarlo modifica il valore in `deploy/docker-compose.prod.yml` (va nel repository: il deploy riscrive la cartella
  `deploy/` sul VPS) e fai il push; `up -d` ricrea il container.

`deploy/measure-p95.ts` (lanciato con `run ... app`) eredita lo stesso `NODE_OPTIONS`.

## 13. Avvisi e notifiche push

Ogni notte, finiti i prezzi (05:00 UTC, fino a ~95 minuti), il `worker` lancia `worker/alerts.ts`: controlla le soglie
della lista dei desideri e le carte nuove delle ricerche salvate, crea gli avvisi del centro avvisi, manda al massimo
una notifica push al giorno a persona e cancella gli avvisi più vecchi di 90 giorni. Parte qualunque sia l'esito dei
prezzi; se fallisce non tocca i prezzi; rilanciato non crea avvisi doppi né manda una seconda push.

Le push hanno bisogno di tre variabili in `deploy/.env` (senza, restano spente e il centro avvisi funziona lo stesso):

```sh
npx web-push generate-vapid-keys   # una volta sola: stampa la chiave pubblica e quella privata
```

```env
VAPID_PUBLIC_KEY=...
VAPID_PRIVATE_KEY=...
VAPID_SUBJECT=mailto:tuo@indirizzo
```

Non cambiare le chiavi dopo il rilascio: le iscrizioni dei dispositivi sono legate alla chiave pubblica, e con una
chiave nuova ognuno dovrebbe riattivare le notifiche dall'account. Per rilanciare il passo a mano:

```sh
docker compose -f deploy/docker-compose.prod.yml exec worker node /app/worker/alerts.ts
```

## 14. Scansione delle carte

La pagina «Scansiona» (`/scan`) riconosce le carte da foto: il browser rimpicciolisce la foto e la manda all'`app`, che
la fa leggere a Claude con la stessa `ANTHROPIC_API_KEY` della ricerca in linguaggio naturale e sceglie la stampa
nell'indice delle carte. Senza chiave la pagina dice che la scansione non è disponibile. Le foto non si salvano, né su
disco né nei log.

Variabili facoltative in `deploy/.env` (vuote = predefinite):

```env
SCAN_MODEL=              # claude-haiku-5-5; solo modelli con un prezzo noto
SCAN_EFFORT=             # low
SCAN_DAILY_BUDGET_USD=   # 1: raggiunto, la scansione si ferma fino a mezzanotte UTC
```

Ogni persona può scansionare 300 foto al giorno. Il registro delle letture (esito, token, costo, senza foto né utente)
resta 180 giorni; il conteggio delle foto di oggi si cancella con il job dei prezzi della notte dopo.

**Verifica della precisione.** Prima di cambiare modello o istruzione, si misura su una raccolta di foto vere tenuta
**fuori dal repository**: una cartella con le foto e `answers.json` (`[{ "file", "set", "number", "lang", "foil" }]`).

```sh
pnpm scan:eval --dir ~/tapped-foto --check   # gratis: controlla le risposte e scrive answers-check.md
pnpm scan:eval --dir ~/tapped-foto           # spende credito: le quattro misure con le soglie
```

## Note di sicurezza

- `deploy/.env` contiene password e chiavi: `chmod 600`, mai nel repository (è già in `.gitignore`).
- Il blocco sugli IP di Cloudflare riguarda Caddy; per più sicurezza limita anche `80/443` ai soli IP di Cloudflare dal firewall del provider.
- Il container gira come utente `node` (non root).
- I log dei container ruotano (`logging` in `docker-compose.prod.yml`: 5 file da 10 MB per servizio), così non riempiono il
  disco; `docker compose -f deploy/docker-compose.prod.yml logs --tail 200 <servizio>` mostra gli ultimi.
