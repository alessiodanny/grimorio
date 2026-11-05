CREATE TABLE "collection_value_daily" (
	"user_id" uuid NOT NULL,
	"date" date NOT NULL,
	"value_cents" bigint NOT NULL,
	"copies" integer NOT NULL,
	"missing" integer NOT NULL,
	CONSTRAINT "collection_value_daily_user_id_date_pk" PRIMARY KEY("user_id","date")
);
--> statement-breakpoint
ALTER TABLE "collection_value_daily" ADD CONSTRAINT "collection_value_daily_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;