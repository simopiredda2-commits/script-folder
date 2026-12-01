ALTER TABLE "studio" ADD COLUMN "supply_warning_days" integer;--> statement-breakpoint
ALTER TABLE "studio" ADD COLUMN "exemption_warning_days" integer;--> statement-breakpoint
ALTER TABLE "clinical_entry" ADD COLUMN "reminder_done_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "clinical_entry" ADD COLUMN "reminder_done_by" uuid;--> statement-breakpoint
ALTER TABLE "clinical_entry" ADD CONSTRAINT "clinical_entry_reminder_done_by_app_user_id_fk" FOREIGN KEY ("reminder_done_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;