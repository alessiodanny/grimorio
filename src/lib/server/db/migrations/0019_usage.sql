CREATE TABLE "usage_daily" (
	"date" date NOT NULL,
	"metric" text NOT NULL,
	"count" integer NOT NULL,
	CONSTRAINT "usage_daily_date_metric_pk" PRIMARY KEY("date","metric"),
	CONSTRAINT "usage_daily_count" CHECK ("usage_daily"."count" >= 0)
);
