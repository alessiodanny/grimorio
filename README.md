# Tapped

Fast multilingual Magic: The Gathering card search engine (SvelteKit + Postgres, in-memory search index).

## Development

```sh
corepack enable
pnpm install
cp .env.example .env
docker compose up -d     # Postgres 17 on :5432
pnpm db:migrate
pnpm seed:fixtures       # small offline dataset (50 cards), or `pnpm run import` for the real data
pnpm dev
```

## Data

- `pnpm seed:fixtures` - loads the committed mini fixtures (50 cards, 393 printings) into `DATABASE_URL`; no network.
  Needs `pnpm db:migrate` first.
- `pnpm run import` - the real daily import (`node worker/import.ts`): downloads the Scryfall bulk data (~500 MB) into
  `DATABASE_URL`. Needs `SCRYFALL_CONTACT` (an email or URL, sent in the User-Agent). Use `pnpm run import`, not
  `pnpm import`, which is a pnpm built-in.
- `pnpm run prices` - the nightly price job (`node worker/prices.ts`): the Cardmarket price guide (public, ~26 MB) and,
  with `CARDTRADER_TOKEN` (account currency EUR), the CardTrader marketplace (~10 GB, 20-95 minutes). Without the token
  CardTrader is skipped. `pnpm seed:fixtures` also loads made-up prices for the mini fixtures.
- `pnpm nl:eval` - eval of the natural-language search (`tests/nl/phrases.json`): translates every phrase with Claude and
  compares the cards found with the reference query on the local database. `--check` validates the references for
  free; any other run **spends Anthropic credit** (`--model`, `--effort`, `--limit`, `--ids`). Needs
  `ANTHROPIC_API_KEY`, which also turns the "Natural language" mode on in `pnpm dev`.
- **Accounts and decks** - sign-in needs a Google or Discord OAuth app (`GOOGLE_*`, `DISCORD_*`, docs/deploy.md). For
  local work, `TAPPED_FAKE_OAUTH=1 pnpm dev` adds a fake provider ("Continue with Fake") that signs in any name; the
  dev server reads it only at start. Never set it in production.
- **Collection imports** - real exports of other apps live in `tests/fixtures/collection/` (see its README); add one
  there before supporting a new format.
- `pnpm symbols:refresh` - re-downloads the official mana symbols from Scryfall into `static/symbols/`.
- `pnpm db:generate` / `pnpm db:migrate` - create / apply Drizzle migrations (`src/lib/server/db/migrations`).

## Tests

- `pnpm check` / `pnpm lint` - type-check (svelte-check) and Prettier + ESLint.
- `pnpm test` - unit tests (`tests/unit`), no services needed.
- `pnpm test:int` - integration tests (`tests/int`). Needs **Docker**: each file starts its own Postgres with
  testcontainers (the dev database is not used).
- `pnpm test:bench` - search latency on a synthetic 32 000-card index (spec §6.6). The p95 ceiling is 20 ms, or
  `TAPPED_P95_LIMIT_MS` (CI uses a tolerant value; the 20 ms target is measured on production hardware, see
  [docs/deploy.md](docs/deploy.md), "Verifica prestazioni").
- `pnpm test:compat` - Scryfall compatibility (≥ 95/100 queries of `tests/compat/queries.txt`) and real-index latency.
  Needs a fully imported database: `COMPAT_DATABASE_URL=<url> pnpm test:compat`. `pnpm compat:refresh` re-downloads the
  expected results from Scryfall (needs `SCRYFALL_CONTACT`); it runs nightly in CI.
- `pnpm test:e2e` - Playwright end-to-end tests (`tests/e2e`). Needs **Docker** (a throwaway Postgres with the mini
  fixtures) and Chromium: `pnpm exec playwright install chromium` once. It builds the app and runs `node build`.

## Deploy

Production runs on a VPS with Docker Compose (app, worker, Postgres, Caddy behind Cloudflare), deployed by GitHub
Actions after a green CI on `main`. Step-by-step guide: [docs/deploy.md](docs/deploy.md).
