# Grimorio

Fast multilingual Magic: The Gathering card search engine (SvelteKit + Postgres).

## Development

```sh
corepack enable
pnpm install
cp .env.example .env
docker compose up -d   # Postgres 17 on :5432
pnpm dev
```

## Scripts

- `pnpm check` / `pnpm lint` - type-check and lint
- `pnpm test` - unit tests (`tests/unit`); `pnpm test:int` - integration tests (`tests/int`, needs Postgres); `pnpm test:e2e` - Playwright (`tests/e2e`)
- `pnpm db:generate` / `pnpm db:migrate` - Drizzle migrations
