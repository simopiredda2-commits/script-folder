CREATE TYPE "public"."infectious_disease_status" AS ENUM('draft', 'sent', 'discarded');--> statement-breakpoint
CREATE TABLE "ref_infectious_disease" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "ref_infectious_disease_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"dataset_id" uuid NOT NULL,
	"code" text NOT NULL,
	"disease" text NOT NULL,
	"printed_text" text NOT NULL,
	"premal_code" text NOT NULL,
	"premal_disease" text NOT NULL,
	"alert" boolean NOT NULL,
	"position" integer NOT NULL,
	"pdf_page" integer,
	"specs_page" integer,
	"transcription_note" text,
	"decree_note" text
);
--> statement-breakpoint
CREATE TABLE "infectious_disease_report" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"patient_id" uuid NOT NULL,
	"archive_id" uuid NOT NULL,
	"doctor_user_id" uuid NOT NULL,
	"status" "infectious_disease_status" DEFAULT 'draft' NOT NULL,
	"detected_at" timestamp with time zone NOT NULL,
	"content" jsonb NOT NULL,
	"recipient" text,
	"sent_at" timestamp with time zone,
	"sent_means" text,
	"sent_note" text,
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
ALTER TABLE "ref_infectious_disease" ADD CONSTRAINT "ref_infectious_disease_dataset_id_reference_dataset_id_fk" FOREIGN KEY ("dataset_id") REFERENCES "public"."reference_dataset"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "infectious_disease_report" ADD CONSTRAINT "infectious_disease_report_patient_id_patient_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patient"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "infectious_disease_report" ADD CONSTRAINT "infectious_disease_report_archive_id_archive_id_fk" FOREIGN KEY ("archive_id") REFERENCES "public"."archive"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "infectious_disease_report" ADD CONSTRAINT "infectious_disease_report_doctor_user_id_app_user_id_fk" FOREIGN KEY ("doctor_user_id") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "infectious_disease_report" ADD CONSTRAINT "infectious_disease_report_sent_recorded_by_app_user_id_fk" FOREIGN KEY ("sent_recorded_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "infectious_disease_report" ADD CONSTRAINT "infectious_disease_report_discarded_by_app_user_id_fk" FOREIGN KEY ("discarded_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "infectious_disease_report" ADD CONSTRAINT "infectious_disease_report_prepared_by_app_user_id_fk" FOREIGN KEY ("prepared_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ref_infectious_disease_dataset_id_premal_code_index" ON "ref_infectious_disease" USING btree ("dataset_id","premal_code");--> statement-breakpoint
CREATE INDEX "ref_infectious_disease_dataset_id_position_index" ON "ref_infectious_disease" USING btree ("dataset_id","position");--> statement-breakpoint
CREATE INDEX "infectious_disease_report_patient_id_index" ON "infectious_disease_report" USING btree ("patient_id");--> statement-breakpoint
CREATE INDEX "infectious_disease_report_doctor_user_id_status_index" ON "infectious_disease_report" USING btree ("doctor_user_id","status");;--> statement-breakpoint
-- Aggiunto a mano (D426): l'elenco delle malattie infettive come le altre banche dati importate, che
-- non si modificano e non si cancellano; la segnalazione come gli altri dati dei pazienti, con lo
-- storico e senza cancellazioni, e una bozza mai inviata si scarta con il motivo.
CREATE TRIGGER ref_infectious_disease_immutable BEFORE UPDATE OR DELETE ON ref_infectious_disease
  FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('Le banche dati importate non si modificano e non si cancellano: si importa una versione nuova');--> statement-breakpoint
CREATE TRIGGER ref_infectious_disease_no_truncate BEFORE TRUNCATE ON ref_infectious_disease
  FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('Le banche dati importate non si svuotano');--> statement-breakpoint
ALTER TABLE "infectious_disease_report" ADD CONSTRAINT "infectious_disease_report_sent_check" CHECK ("status" <> 'sent' OR ("sent_at" IS NOT NULL AND "sent_means" IS NOT NULL AND "recipient" IS NOT NULL AND "sent_recorded_by" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "infectious_disease_report" ADD CONSTRAINT "infectious_disease_report_means_check" CHECK ("sent_means" IS NULL OR "sent_means" IN ('pec', 'portale', 'fax', 'email', 'telefono', 'mano', 'altro'));--> statement-breakpoint
ALTER TABLE "infectious_disease_report" ADD CONSTRAINT "infectious_disease_report_discard_check" CHECK ("status" <> 'discarded' OR ("discard_reason" IS NOT NULL AND "discarded_at" IS NOT NULL AND "discarded_by" IS NOT NULL));--> statement-breakpoint
CREATE TRIGGER infectious_disease_report_history AFTER INSERT OR UPDATE ON infectious_disease_report FOR EACH ROW EXECUTE FUNCTION mmg_record_change();--> statement-breakpoint
CREATE TRIGGER infectious_disease_report_no_delete BEFORE DELETE ON infectious_disease_report FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano: una segnalazione mai inviata si scarta con il motivo');--> statement-breakpoint
CREATE TRIGGER infectious_disease_report_no_truncate BEFORE TRUNCATE ON infectious_disease_report FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano');
