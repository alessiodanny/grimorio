CREATE TABLE "nl_cache" (
	"normalized_text" text NOT NULL,
	"locale" text NOT NULL,
	"model" text NOT NULL,
	"prompt_version" text NOT NULL,
	"status" text NOT NULL,
	"query" text NOT NULL,
	"explanation" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"hits" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "nl_cache_normalized_text_locale_model_prompt_version_pk" PRIMARY KEY("normalized_text","locale","model","prompt_version")
);
--> statement-breakpoint
CREATE TABLE "nl_requests" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"text" text NOT NULL,
	"locale" text NOT NULL,
	"status" text NOT NULL,
	"query" text,
	"cached" boolean NOT NULL,
	"model" text,
	"prompt_version" text,
	"attempts" smallint DEFAULT 0 NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"cache_read_tokens" integer DEFAULT 0 NOT NULL,
	"cache_write_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"cost_usd" numeric(10, 6) DEFAULT 0 NOT NULL,
	"latency_ms" integer DEFAULT 0 NOT NULL,
	"result_count" integer
);
--> statement-breakpoint
CREATE INDEX "nl_requests_created_at_idx" ON "nl_requests" USING btree ("created_at");