CREATE TABLE "collection_items" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"printing_id" uuid NOT NULL,
	"oracle_id" uuid NOT NULL,
	"card_name" text NOT NULL,
	"finish" text NOT NULL,
	"lang" text NOT NULL,
	"condition" text DEFAULT 'NM' NOT NULL,
	"quantity" integer NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "collection_items_finish" CHECK ("collection_items"."finish" IN ('nonfoil', 'foil', 'etched')),
	CONSTRAINT "collection_items_condition" CHECK ("collection_items"."condition" IN ('M', 'NM', 'SP', 'MP', 'PL', 'PO')),
	CONSTRAINT "collection_items_lang" CHECK ("collection_items"."lang" ~ '^[a-z]{2,3}$'),
	CONSTRAINT "collection_items_quantity" CHECK ("collection_items"."quantity" BETWEEN 1 AND 9999)
);
--> statement-breakpoint
ALTER TABLE "collection_items" ADD CONSTRAINT "collection_items_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "collection_items_key_uq" ON "collection_items" USING btree ("user_id","printing_id","finish","lang","condition");--> statement-breakpoint
CREATE INDEX "collection_items_user_oracle_idx" ON "collection_items" USING btree ("user_id","oracle_id");