CREATE TYPE "public"."occupational_disease_status" AS ENUM('draft', 'sent', 'discarded');--> statement-breakpoint
CREATE TABLE "occupational_disease_certificate" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"patient_id" uuid NOT NULL,
	"archive_id" uuid NOT NULL,
	"doctor_user_id" uuid NOT NULL,
	"status" "occupational_disease_status" DEFAULT 'draft' NOT NULL,
	"type" text NOT NULL,
	"issue_date" date NOT NULL,
	"first_id" uuid,
	"content" jsonb NOT NULL,
	"protocol" text,
	"sent_on" date,
	"protocol_recorded_at" timestamp with time zone,
	"protocol_recorded_by" uuid,
	"art139_sent_on" date,
	"art139_recipients" text,
	"art139_recorded_at" timestamp with time zone,
	"art139_recorded_by" uuid,
	"discard_reason" text,
	"discarded_at" timestamp with time zone,
	"discarded_by" uuid,
	"prepared_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "occupational_disease_certificate" ADD CONSTRAINT "occupational_disease_certificate_patient_id_patient_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patient"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "occupational_disease_certificate" ADD CONSTRAINT "occupational_disease_certificate_archive_id_archive_id_fk" FOREIGN KEY ("archive_id") REFERENCES "public"."archive"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "occupational_disease_certificate" ADD CONSTRAINT "occupational_disease_certificate_doctor_user_id_app_user_id_fk" FOREIGN KEY ("doctor_user_id") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "occupational_disease_certificate" ADD CONSTRAINT "occupational_disease_certificate_first_id_occupational_disease_certificate_id_fk" FOREIGN KEY ("first_id") REFERENCES "public"."occupational_disease_certificate"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "occupational_disease_certificate" ADD CONSTRAINT "occupational_disease_certificate_protocol_recorded_by_app_user_id_fk" FOREIGN KEY ("protocol_recorded_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "occupational_disease_certificate" ADD CONSTRAINT "occupational_disease_certificate_art139_recorded_by_app_user_id_fk" FOREIGN KEY ("art139_recorded_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "occupational_disease_certificate" ADD CONSTRAINT "occupational_disease_certificate_discarded_by_app_user_id_fk" FOREIGN KEY ("discarded_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "occupational_disease_certificate" ADD CONSTRAINT "occupational_disease_certificate_prepared_by_app_user_id_fk" FOREIGN KEY ("prepared_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "occupational_disease_certificate_patient_id_index" ON "occupational_disease_certificate" USING btree ("patient_id");--> statement-breakpoint
CREATE INDEX "occupational_disease_certificate_doctor_user_id_status_index" ON "occupational_disease_certificate" USING btree ("doctor_user_id","status");--> statement-breakpoint
-- Aggiunto a mano (D320): il certificato come gli altri dati dei pazienti, con lo storico e senza
-- cancellazioni; una bozza mai inviata si scarta con il motivo.
ALTER TABLE "occupational_disease_certificate" ADD CONSTRAINT "occupational_disease_certificate_type_check" CHECK ("type" IN ('primo', 'continuativo', 'definitivo', 'riammissione'));--> statement-breakpoint
CREATE TRIGGER occupational_disease_certificate_history AFTER INSERT OR UPDATE ON occupational_disease_certificate FOR EACH ROW EXECUTE FUNCTION mmg_record_change();--> statement-breakpoint
CREATE TRIGGER occupational_disease_certificate_no_delete BEFORE DELETE ON occupational_disease_certificate FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano: un certificato mai inviato si scarta con il motivo');--> statement-breakpoint
CREATE TRIGGER occupational_disease_certificate_no_truncate BEFORE TRUNCATE ON occupational_disease_certificate FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano');
