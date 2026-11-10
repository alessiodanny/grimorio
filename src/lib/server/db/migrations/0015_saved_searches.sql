CREATE TABLE "oracle_first_seen" (
	"oracle_id" uuid PRIMARY KEY NOT NULL,
	"first_seen" date,
	"seq" bigserial NOT NULL
);
--> statement-breakpoint
CREATE TABLE "saved_searches" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"query" text NOT NULL,
	"alert" boolean DEFAULT false NOT NULL,
	"checked_seq" bigint DEFAULT 0 NOT NULL,
	"new_count" integer DEFAULT 0 NOT NULL,
	"new_cards" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"new_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "saved_searches_name_len" CHECK (char_length("saved_searches"."name") BETWEEN 1 AND 60),
	CONSTRAINT "saved_searches_query_len" CHECK (char_length("saved_searches"."query") BETWEEN 1 AND 1000)
);
--> statement-breakpoint
ALTER TABLE "saved_searches" ADD CONSTRAINT "saved_searches_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "saved_searches_user_idx" ON "saved_searches" USING btree ("user_id");