ALTER TABLE "oracle_cards" ADD COLUMN "content_warning" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "printings" ADD COLUMN "promo_types" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "printings" ADD COLUMN "flavor_name" text;