CREATE TABLE "accounts" (
	"provider" text NOT NULL,
	"provider_user_id" text NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "accounts_provider_provider_user_id_pk" PRIMARY KEY("provider","provider_user_id")
);
--> statement-breakpoint
CREATE TABLE "deck_cards" (
	"deck_id" text NOT NULL,
	"board" text NOT NULL,
	"oracle_id" uuid NOT NULL,
	"printing_id" uuid,
	"card_name" text NOT NULL,
	"quantity" smallint NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deck_cards_deck_id_board_oracle_id_pk" PRIMARY KEY("deck_id","board","oracle_id"),
	CONSTRAINT "deck_cards_board" CHECK ("deck_cards"."board" IN ('commander', 'main', 'side', 'maybe')),
	CONSTRAINT "deck_cards_quantity" CHECK ("deck_cards"."quantity" BETWEEN 1 AND 250)
);
--> statement-breakpoint
CREATE TABLE "decks" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"format" text,
	"description" text DEFAULT '' NOT NULL,
	"visibility" text DEFAULT 'private' NOT NULL,
	"cover_oracle_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "decks_id_format" CHECK ("decks"."id" ~ '^[0-9A-Za-z]{10}$'),
	CONSTRAINT "decks_name_len" CHECK (char_length("decks"."name") BETWEEN 1 AND 100),
	CONSTRAINT "decks_description_len" CHECK (char_length("decks"."description") <= 5000),
	CONSTRAINT "decks_visibility" CHECK ("decks"."visibility" IN ('private', 'public'))
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"display_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_display_name_len" CHECK (char_length("users"."display_name") BETWEEN 1 AND 40)
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deck_cards" ADD CONSTRAINT "deck_cards_deck_id_decks_id_fk" FOREIGN KEY ("deck_id") REFERENCES "public"."decks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decks" ADD CONSTRAINT "decks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "accounts_user_provider_uq" ON "accounts" USING btree ("user_id","provider");--> statement-breakpoint
CREATE INDEX "decks_user_updated_idx" ON "decks" USING btree ("user_id","updated_at");--> statement-breakpoint
CREATE INDEX "decks_visibility_updated_idx" ON "decks" USING btree ("visibility","updated_at");--> statement-breakpoint
CREATE INDEX "sessions_user_id_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sessions_expires_at_idx" ON "sessions" USING btree ("expires_at");