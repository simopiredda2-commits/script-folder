ALTER TABLE "vaccination_detail" ADD COLUMN "archive_id" uuid;--> statement-breakpoint
ALTER TABLE "vaccination_detail" ADD COLUMN "influenza_season" text;--> statement-breakpoint
ALTER TABLE "vaccination_detail" ADD COLUMN "risk_category" text;--> statement-breakpoint
ALTER TABLE "vaccination_detail" ADD CONSTRAINT "vaccination_detail_archive_id_archive_id_fk" FOREIGN KEY ("archive_id") REFERENCES "public"."archive"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "vaccination_detail_archive_id_influenza_season_index" ON "vaccination_detail" USING btree ("archive_id","influenza_season");--> statement-breakpoint
ALTER TABLE "vaccination_detail" ADD CONSTRAINT "vaccination_detail_influenza_season" CHECK ("vaccination_detail"."influenza_season" ~ '^[0-9]{4}-[0-9]{4}$');--> statement-breakpoint
ALTER TABLE "vaccination_detail" ADD CONSTRAINT "vaccination_detail_risk_category" CHECK ("vaccination_detail"."risk_category" IS NULL OR ("vaccination_detail"."influenza_season" IS NOT NULL AND "vaccination_detail"."risk_category" ~ '^[A-Z][A-Z0-9-]*$'));