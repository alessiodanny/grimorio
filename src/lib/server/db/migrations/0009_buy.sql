CREATE TABLE "cardtrader_offers" (
	"printing_id" uuid NOT NULL,
	"foil" boolean NOT NULL,
	"seller_id" integer NOT NULL,
	"condition" smallint NOT NULL,
	"price" integer NOT NULL,
	"quantity" smallint NOT NULL,
	"blueprint_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cardtrader_sellers" (
	"id" integer PRIMARY KEY NOT NULL,
	"username" text NOT NULL,
	"country" text NOT NULL,
	"pro" boolean NOT NULL,
	"zero" boolean NOT NULL,
	"shipping" jsonb,
	"shipping_checked_at" timestamp with time zone,
	"seen_on" date NOT NULL
);
--> statement-breakpoint
CREATE INDEX "cardtrader_offers_printing_idx" ON "cardtrader_offers" USING btree ("printing_id","foil");