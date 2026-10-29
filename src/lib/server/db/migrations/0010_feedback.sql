CREATE TABLE "feedback" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"kind" text NOT NULL,
	"message" text NOT NULL,
	"contact" text,
	"page" text,
	"locale" text NOT NULL,
	"user_id" uuid,
	"status" text DEFAULT 'new' NOT NULL,
	CONSTRAINT "feedback_kind" CHECK ("feedback"."kind" IN ('idea', 'problem', 'other')),
	CONSTRAINT "feedback_status" CHECK ("feedback"."status" IN ('new', 'read', 'done')),
	CONSTRAINT "feedback_locale" CHECK ("feedback"."locale" IN ('it', 'en')),
	CONSTRAINT "feedback_message_len" CHECK (char_length("feedback"."message") BETWEEN 1 AND 2000),
	CONSTRAINT "feedback_contact_len" CHECK (char_length("feedback"."contact") <= 200),
	CONSTRAINT "feedback_page" CHECK (char_length("feedback"."page") <= 300 AND "feedback"."page" LIKE '/%' AND "feedback"."page" NOT LIKE '//%')
);
--> statement-breakpoint
ALTER TABLE "feedback" ADD CONSTRAINT "feedback_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "feedback_created_at_idx" ON "feedback" USING btree ("created_at");