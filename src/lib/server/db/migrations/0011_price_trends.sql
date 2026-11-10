CREATE TABLE "price_trends" (
	"printing_id" uuid NOT NULL,
	"foil" boolean NOT NULL,
	"change" real NOT NULL,
	"days" smallint NOT NULL,
	"source" text NOT NULL,
	"date" date NOT NULL,
	CONSTRAINT "price_trends_printing_id_foil_pk" PRIMARY KEY("printing_id","foil"),
	CONSTRAINT "price_trends_source" CHECK ("price_trends"."source" IN ('cardmarket', 'cardtrader'))
);
