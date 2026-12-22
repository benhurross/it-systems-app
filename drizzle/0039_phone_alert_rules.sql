ALTER TABLE "phones" ADD COLUMN "alerted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "phones" ADD COLUMN "online_streak" integer DEFAULT 0 NOT NULL;