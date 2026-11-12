# syntax=docker/dockerfile:1
#
# One image for both services (see docker-compose.prod.yml):
#   app    -> node deploy/start.ts        (Drizzle migrations, then the SvelteKit adapter-node server)
#   worker -> supercronic deploy/crontab  (daily import + nightly backup)
#
# Build from the repository root:  docker build -f deploy/Dockerfile -t tapped .
# Node runs the TypeScript files (deploy/start.ts, worker/import.ts) natively, no tsx.

ARG NODE_IMAGE=node:24-trixie-slim

# The build and prod-deps stages run on the builder's own architecture ($BUILDPLATFORM): their output
# is plain JavaScript (no native modules among the runtime dependencies, install scripts off), the same
# for any target. Only the runtime stage is built for the target (linux/arm64 on the VPS), so CI on an
# x86 runner emulates just its apt-get instead of the whole install and build.

# ---- build: install everything, compile Paraglide, build the SvelteKit app ---------------------
FROM --platform=$BUILDPLATFORM ${NODE_IMAGE} AS build
ENV CI=true
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --ignore-scripts
COPY . .
# SvelteKit validates the declared env vars while building; this placeholder is only for that RUN
# (nothing connects to it, and the real value is read at runtime).
RUN pnpm paraglide && DATABASE_URL=postgres://build:build@localhost:5432/build pnpm build

# ---- prod-deps: runtime node_modules only (drizzle-orm, postgres, re2js, stream-json) ----------
FROM --platform=$BUILDPLATFORM ${NODE_IMAGE} AS prod-deps
ENV CI=true
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --prod --ignore-scripts

# ---- runtime ---------------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS runtime
ARG TARGETARCH
# supercronic: cron for containers (no daemon, logs to stdout, exits on a bad crontab).
ARG SUPERCRONIC_VERSION=v0.2.51
ARG SUPERCRONIC_SHA256_AMD64=cc232108374e8e2b537045f2d5eaa1229f619db314c3ba6a14d38b35dc0aa123
ARG SUPERCRONIC_SHA256_ARM64=4ae22576a78223d8ccdf5f3b3660a5cbb5288416bf0ca96afc4a36d195932b94

# postgresql-client-17: pg_dump must be >= the server's major version (postgres:17).
# curl: used by backup.sh for the optional healthcheck ping.
# rclone: single static binary that speaks any S3-compatible API (see deploy/backup.sh).
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl postgresql-client-17 rclone \
 && case "${TARGETARCH:-amd64}" in \
      amd64) sha="${SUPERCRONIC_SHA256_AMD64}" ;; \
      arm64) sha="${SUPERCRONIC_SHA256_ARM64}" ;; \
      *) echo "unsupported arch ${TARGETARCH}" >&2; exit 1 ;; \
    esac \
 && curl -fsSL -o /usr/local/bin/supercronic \
      "https://github.com/aptible/supercronic/releases/download/${SUPERCRONIC_VERSION}/supercronic-linux-${TARGETARCH:-amd64}" \
 && echo "${sha}  /usr/local/bin/supercronic" | sha256sum -c - \
 && chmod +x /usr/local/bin/supercronic \
 && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production
WORKDIR /app
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/build ./build
COPY --chown=node:node package.json ./
# Run by plain Node outside the SvelteKit bundle (relative .ts imports, native type stripping):
#   deploy/start.ts      -> the Drizzle migrations in src/lib/server/db/migrations
#   worker/import.ts     -> src/lib/server/{db,import,scryfall} (no runtime import of src/lib/query)
#   worker/prices.ts     -> src/lib/server/prices and the shipping model in src/lib/buy
#   worker/backfill-mtgjson.ts -> src/lib/server/prices and the history helpers in src/lib/prices
#   deploy/measure-p95.ts -> src/lib/server/{index,search} and the query engine in src/lib/query
#   the database schema    -> the deck tags in src/lib/deck/tags.ts (a check constraint, fase 12)
# The app itself only needs build/: its server code, query engine included, is bundled there.
# tests/unit/deploy/image-files.test.ts checks that these copies cover what the scripts import.
COPY --chown=node:node src/lib/server ./src/lib/server
COPY --chown=node:node src/lib/query ./src/lib/query
COPY --chown=node:node src/lib/buy ./src/lib/buy
COPY --chown=node:node src/lib/deck/tags.ts ./src/lib/deck/tags.ts
COPY --chown=node:node src/lib/prices ./src/lib/prices
COPY --chown=node:node src/lib/wishlist ./src/lib/wishlist
COPY --chown=node:node src/lib/searches ./src/lib/searches
COPY --chown=node:node src/lib/alerts ./src/lib/alerts
COPY --chown=node:node worker ./worker
COPY --chown=node:node deploy/start.ts deploy/measure-p95.ts deploy/crontab deploy/backup.sh deploy/restore.sh ./deploy/
# The latency queries run by deploy/measure-p95.ts (docs/deploy.md, "Verifica prestazioni").
COPY --chown=node:node tests/bench/measure.ts ./tests/bench/measure.ts
RUN chmod +x deploy/backup.sh deploy/restore.sh

USER node
EXPOSE 3000
ENV PORT=3000
CMD ["node", "deploy/start.ts"]
