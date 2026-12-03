ALTER TABLE "ref_exemption_service" ALTER COLUMN "service_code" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "ref_exemption_service" ADD COLUMN "entry_type" text DEFAULT 'prestazione' NOT NULL;--> statement-breakpoint
ALTER TABLE "ref_exemption_service" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "ref_exemption_service" ADD COLUMN "marker" text;--> statement-breakpoint
ALTER TABLE "ref_exemption_service" ADD COLUMN "note" text;--> statement-breakpoint
ALTER TABLE "ref_exemption_service" ADD COLUMN "frequency" text;--> statement-breakpoint
ALTER TABLE "ref_exemption_service" ADD COLUMN "alternative" text;--> statement-breakpoint
ALTER TABLE "ref_exemption_service" ADD COLUMN "condition" text;