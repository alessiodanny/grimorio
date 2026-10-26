-- Hand-written: drizzle-kit cannot generate partitioned tables.
-- Typing counterpart: src/lib/server/db/price-snapshots.ts (keep in sync).
-- No FK to printings (they are rewritten on every import; history must outlive them).
-- No default partition: the worker creates price_snapshots_YYYY_MM partitions ahead of time.
CREATE TABLE "price_snapshots" (
	"printing_id" uuid NOT NULL,
	"date" date NOT NULL,
	"eur" numeric,
	"eur_foil" numeric,
	"usd" numeric,
	"usd_foil" numeric,
	"usd_etched" numeric,
	"tix" numeric,
	CONSTRAINT "price_snapshots_pk" PRIMARY KEY ("printing_id", "date")
) PARTITION BY RANGE ("date");
