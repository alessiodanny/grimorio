CREATE TABLE "wishlist_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"oracle_id" uuid NOT NULL,
	"printing_id" uuid,
	"foil" boolean NOT NULL,
	"card_name" text NOT NULL,
	"below_cents" integer,
	"drop_percent" smallint,
	"base_cents" integer,
	"price_cents" integer,
	"price_date" date,
	"triggered" boolean DEFAULT false NOT NULL,
	"triggered_at" timestamp with time zone,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wishlist_items_key_uq" UNIQUE NULLS NOT DISTINCT("user_id","oracle_id","printing_id","foil"),
	CONSTRAINT "wishlist_items_below" CHECK ("wishlist_items"."below_cents" > 0),
	CONSTRAINT "wishlist_items_drop" CHECK ("wishlist_items"."drop_percent" BETWEEN 1 AND 90)
);
--> statement-breakpoint
ALTER TABLE "wishlist_items" ADD CONSTRAINT "wishlist_items_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;