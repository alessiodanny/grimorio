CREATE TABLE "import_runs" (
	"id" serial PRIMARY KEY NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"status" text NOT NULL,
	"bulk_updated_at" jsonb,
	"counts" jsonb,
	"error" text
);
--> statement-breakpoint
CREATE TABLE "oracle_cards" (
	"oracle_id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"mana_cost" text,
	"cmc" numeric NOT NULL,
	"type_line" text NOT NULL,
	"oracle_text" text,
	"colors" text[] NOT NULL,
	"color_identity" text[] NOT NULL,
	"keywords" text[] NOT NULL,
	"power" text,
	"toughness" text,
	"loyalty" text,
	"defense" text,
	"layout" text NOT NULL,
	"card_faces" jsonb,
	"legalities" jsonb NOT NULL,
	"reserved" boolean NOT NULL,
	"edhrec_rank" integer,
	"data" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "printings" (
	"id" uuid PRIMARY KEY NOT NULL,
	"oracle_id" uuid NOT NULL,
	"set_code" text NOT NULL,
	"collector_number" text NOT NULL,
	"lang" text NOT NULL,
	"rarity" text NOT NULL,
	"released_at" date NOT NULL,
	"artist" text,
	"printed_name" text,
	"printed_type_line" text,
	"printed_text" text,
	"image_uris" jsonb,
	"finishes" text[] NOT NULL,
	"promo" boolean NOT NULL,
	"digital" boolean NOT NULL,
	"full_art" boolean NOT NULL,
	"textless" boolean NOT NULL,
	"highres_image" boolean NOT NULL,
	"cardmarket_id" integer,
	"tcgplayer_id" integer,
	"data" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rulings" (
	"id" serial PRIMARY KEY NOT NULL,
	"oracle_id" uuid NOT NULL,
	"source" text NOT NULL,
	"published_at" date NOT NULL,
	"comment" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sets" (
	"code" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"set_type" text NOT NULL,
	"released_at" date,
	"card_count" integer NOT NULL,
	"icon_svg_uri" text,
	"parent_set_code" text,
	"data" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "printings" ADD CONSTRAINT "printings_oracle_id_oracle_cards_oracle_id_fk" FOREIGN KEY ("oracle_id") REFERENCES "public"."oracle_cards"("oracle_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rulings" ADD CONSTRAINT "rulings_oracle_id_oracle_cards_oracle_id_fk" FOREIGN KEY ("oracle_id") REFERENCES "public"."oracle_cards"("oracle_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "printings_oracle_id_idx" ON "printings" USING btree ("oracle_id");--> statement-breakpoint
CREATE INDEX "printings_set_code_idx" ON "printings" USING btree ("set_code");--> statement-breakpoint
CREATE UNIQUE INDEX "printings_set_collector_lang_uq" ON "printings" USING btree ("set_code","collector_number","lang");--> statement-breakpoint
CREATE INDEX "rulings_oracle_id_idx" ON "rulings" USING btree ("oracle_id");