-- Hand-written: drizzle-kit cannot generate partitioned tables.
-- Typing counterpart: src/lib/server/db/prices.ts (keep in sync).
-- Same columns as the *_current tables, with `date` in the key. Only changed values are written
-- (spec fase 2 §5.2). No FK to printings, as for price_snapshots. No default partition: the price
-- job creates <table>_yYYYYmMM partitions ahead of time.
CREATE TABLE "cardmarket_price_history" (
	"id_product" integer NOT NULL,
	"low" integer,
	"trend" integer,
	"avg30" integer,
	"low_foil" integer,
	"trend_foil" integer,
	"avg30_foil" integer,
	"date" date NOT NULL,
	CONSTRAINT "cardmarket_price_history_pk" PRIMARY KEY ("id_product", "date")
) PARTITION BY RANGE ("date");
--> statement-breakpoint
CREATE TABLE "cardtrader_price_history" (
	"printing_id" uuid NOT NULL,
	"foil" boolean NOT NULL,
	"min" integer,
	"min_zero" integer,
	"count" smallint NOT NULL,
	"blueprint_id" integer NOT NULL,
	"date" date NOT NULL,
	CONSTRAINT "cardtrader_price_history_pk" PRIMARY KEY ("printing_id", "foil", "date")
) PARTITION BY RANGE ("date");
