CREATE TABLE "work_injury_submission" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"certificate_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"environment" text NOT NULL,
	"request" jsonb,
	"tracking" jsonb,
	"response" jsonb,
	"outcome" text NOT NULL,
	"error_codes" jsonb,
	"error_message" text,
	"duration_ms" integer,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "work_injury_certificate" ADD COLUMN "inail_certificate_id" text;--> statement-breakpoint
ALTER TABLE "work_injury_certificate" ADD COLUMN "inail_office" text;--> statement-breakpoint
ALTER TABLE "work_injury_certificate" ADD COLUMN "send_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "work_injury_certificate" ADD COLUMN "sent_channel" text;--> statement-breakpoint
ALTER TABLE "work_injury_certificate" ADD COLUMN "last_error_kind" "send_error_kind";--> statement-breakpoint
ALTER TABLE "work_injury_certificate" ADD COLUMN "last_errors" jsonb;--> statement-breakpoint
ALTER TABLE "work_injury_certificate" ADD COLUMN "last_error_message" text;--> statement-breakpoint
ALTER TABLE "work_injury_certificate" ADD COLUMN "last_warnings" jsonb;--> statement-breakpoint
ALTER TABLE "work_injury_submission" ADD CONSTRAINT "work_injury_submission_certificate_id_work_injury_certificate_id_fk" FOREIGN KEY ("certificate_id") REFERENCES "public"."work_injury_certificate"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_injury_submission" ADD CONSTRAINT "work_injury_submission_user_id_app_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "work_injury_submission_certificate_id_index" ON "work_injury_submission" USING btree ("certificate_id");--> statement-breakpoint
-- Aggiunto a mano (D319): gli invii all'INAIL come quelli all'INPS non si cambiano e non si
-- cancellano; il canale è il file o il servizio.
ALTER TABLE "work_injury_certificate" ADD CONSTRAINT "work_injury_certificate_sent_channel_check" CHECK ("sent_channel" IS NULL OR "sent_channel" IN ('file', 'servizio'));--> statement-breakpoint
CREATE TRIGGER work_injury_submission_immutable BEFORE UPDATE OR DELETE ON work_injury_submission
  FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('Gli invii all''INAIL non si modificano e non si cancellano');--> statement-breakpoint
CREATE TRIGGER work_injury_submission_no_truncate BEFORE TRUNCATE ON work_injury_submission
  FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('Gli invii all''INAIL non si svuotano');
