CREATE TABLE "cardmarket_prices_current" (
	"id_product" integer PRIMARY KEY NOT NULL,
	"low" integer,
	"trend" integer,
	"avg30" integer,
	"low_foil" integer,
	"trend_foil" integer,
	"avg30_foil" integer,
	"date" date NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cardtrader_blueprints" (
	"id" integer PRIMARY KEY NOT NULL,
	"expansion_id" integer NOT NULL,
	"scryfall_id" uuid,
	"name" text NOT NULL,
	"version" text,
	"card_market_ids" integer[] DEFAULT '{}' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cardtrader_prices_current" (
	"printing_id" uuid NOT NULL,
	"foil" boolean NOT NULL,
	"min" integer,
	"min_zero" integer,
	"count" smallint NOT NULL,
	"blueprint_id" integer NOT NULL,
	"date" date NOT NULL,
	CONSTRAINT "cardtrader_prices_current_printing_id_foil_pk" PRIMARY KEY("printing_id","foil")
);
--> statement-breakpoint
ALTER TABLE "import_runs" ADD COLUMN "kind" text DEFAULT 'scryfall' NOT NULL;