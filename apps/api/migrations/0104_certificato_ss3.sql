CREATE TYPE "public"."ss3_certificate_status" AS ENUM('draft', 'sent', 'discarded');--> statement-breakpoint
CREATE TABLE "ss3_certificate" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"patient_id" uuid NOT NULL,
	"archive_id" uuid NOT NULL,
	"doctor_user_id" uuid NOT NULL,
	"status" "ss3_certificate_status" DEFAULT 'draft' NOT NULL,
	"content" jsonb NOT NULL,
	"inps_number" text,
	"sent_at" timestamp with time zone,
	"sent_recorded_at" timestamp with time zone,
	"sent_recorded_by" uuid,
	"discard_reason" text,
	"discarded_at" timestamp with time zone,
	"discarded_by" uuid,
	"prepared_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ss3_certificate" ADD CONSTRAINT "ss3_certificate_patient_id_patient_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patient"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ss3_certificate" ADD CONSTRAINT "ss3_certificate_archive_id_archive_id_fk" FOREIGN KEY ("archive_id") REFERENCES "public"."archive"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ss3_certificate" ADD CONSTRAINT "ss3_certificate_doctor_user_id_app_user_id_fk" FOREIGN KEY ("doctor_user_id") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ss3_certificate" ADD CONSTRAINT "ss3_certificate_sent_recorded_by_app_user_id_fk" FOREIGN KEY ("sent_recorded_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ss3_certificate" ADD CONSTRAINT "ss3_certificate_discarded_by_app_user_id_fk" FOREIGN KEY ("discarded_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ss3_certificate" ADD CONSTRAINT "ss3_certificate_prepared_by_app_user_id_fk" FOREIGN KEY ("prepared_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ss3_certificate_patient_id_index" ON "ss3_certificate" USING btree ("patient_id");--> statement-breakpoint
CREATE INDEX "ss3_certificate_doctor_user_id_status_index" ON "ss3_certificate" USING btree ("doctor_user_id","status");--> statement-breakpoint
ALTER TABLE "ss3_certificate" ADD CONSTRAINT "ss3_certificate_sent_check" CHECK ("status" <> 'sent' OR ("inps_number" IS NOT NULL AND "sent_at" IS NOT NULL AND "sent_recorded_by" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "ss3_certificate" ADD CONSTRAINT "ss3_certificate_discard_check" CHECK ("status" <> 'discarded' OR ("discard_reason" IS NOT NULL AND "discarded_at" IS NOT NULL AND "discarded_by" IS NOT NULL));--> statement-breakpoint
CREATE TRIGGER ss3_certificate_history AFTER INSERT OR UPDATE ON ss3_certificate FOR EACH ROW EXECUTE FUNCTION mmg_record_change();--> statement-breakpoint
CREATE TRIGGER ss3_certificate_no_delete BEFORE DELETE ON ss3_certificate FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano: un certificato mai inviato si scarta con il motivo');--> statement-breakpoint
CREATE TRIGGER ss3_certificate_no_truncate BEFORE TRUNCATE ON ss3_certificate FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano');
