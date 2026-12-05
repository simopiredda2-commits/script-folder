ALTER TABLE "aft_member" ADD COLUMN "shares_counts" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "aft_member" ADD COLUMN "shares_counts_changed_at" timestamp with time zone;