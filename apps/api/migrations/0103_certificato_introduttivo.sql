CREATE TYPE "public"."disability_certificate_status" AS ENUM('draft', 'sent', 'discarded');--> statement-breakpoint
CREATE TABLE "ref_disability_documentation" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "ref_disability_documentation_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"dataset_id" uuid NOT NULL,
	"pathology" text NOT NULL,
	"category" text NOT NULL,
	"excluded_fifth_digits" text,
	"part" text NOT NULL,
	"level" integer NOT NULL,
	"item" text NOT NULL,
	"position" integer NOT NULL,
	"gazette_page" integer,
	"pdf_page" integer,
	"transcription_note" text
);
--> statement-breakpoint
CREATE TABLE "disability_certificate" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"patient_id" uuid NOT NULL,
	"archive_id" uuid NOT NULL,
	"doctor_user_id" uuid NOT NULL,
	"status" "disability_certificate_status" DEFAULT 'draft' NOT NULL,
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
ALTER TABLE "ref_disability_documentation" ADD CONSTRAINT "ref_disability_documentation_dataset_id_reference_dataset_id_fk" FOREIGN KEY ("dataset_id") REFERENCES "public"."reference_dataset"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "disability_certificate" ADD CONSTRAINT "disability_certificate_patient_id_patient_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patient"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "disability_certificate" ADD CONSTRAINT "disability_certificate_archive_id_archive_id_fk" FOREIGN KEY ("archive_id") REFERENCES "public"."archive"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "disability_certificate" ADD CONSTRAINT "disability_certificate_doctor_user_id_app_user_id_fk" FOREIGN KEY ("doctor_user_id") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "disability_certificate" ADD CONSTRAINT "disability_certificate_sent_recorded_by_app_user_id_fk" FOREIGN KEY ("sent_recorded_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "disability_certificate" ADD CONSTRAINT "disability_certificate_discarded_by_app_user_id_fk" FOREIGN KEY ("discarded_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "disability_certificate" ADD CONSTRAINT "disability_certificate_prepared_by_app_user_id_fk" FOREIGN KEY ("prepared_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ref_disability_documentation_dataset_id_category_index" ON "ref_disability_documentation" USING btree ("dataset_id","category");--> statement-breakpoint
CREATE INDEX "ref_disability_documentation_dataset_id_position_index" ON "ref_disability_documentation" USING btree ("dataset_id","position");--> statement-breakpoint
CREATE INDEX "disability_certificate_patient_id_index" ON "disability_certificate" USING btree ("patient_id");--> statement-breakpoint
CREATE INDEX "disability_certificate_doctor_user_id_status_index" ON "disability_certificate" USING btree ("doctor_user_id","status");--> statement-breakpoint
-- Aggiunto a mano (D427): la documentazione del DM 94/2025 come le altre banche dati importate, che
-- non si modificano e non si cancellano; il certificato introduttivo come gli altri dati dei
-- pazienti, con lo storico e senza cancellazioni, e una bozza mai inviata si scarta con il motivo.
CREATE TRIGGER ref_disability_documentation_immutable BEFORE UPDATE OR DELETE ON ref_disability_documentation
  FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('Le banche dati importate non si modificano e non si cancellano: si importa una versione nuova');--> statement-breakpoint
CREATE TRIGGER ref_disability_documentation_no_truncate BEFORE TRUNCATE ON ref_disability_documentation
  FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('Le banche dati importate non si svuotano');--> statement-breakpoint
ALTER TABLE "disability_certificate" ADD CONSTRAINT "disability_certificate_sent_check" CHECK ("status" <> 'sent' OR ("inps_number" IS NOT NULL AND "sent_at" IS NOT NULL AND "sent_recorded_by" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "disability_certificate" ADD CONSTRAINT "disability_certificate_discard_check" CHECK ("status" <> 'discarded' OR ("discard_reason" IS NOT NULL AND "discarded_at" IS NOT NULL AND "discarded_by" IS NOT NULL));--> statement-breakpoint
CREATE TRIGGER disability_certificate_history AFTER INSERT OR UPDATE ON disability_certificate FOR EACH ROW EXECUTE FUNCTION mmg_record_change();--> statement-breakpoint
CREATE TRIGGER disability_certificate_no_delete BEFORE DELETE ON disability_certificate FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano: un certificato mai inviato si scarta con il motivo');--> statement-breakpoint
CREATE TRIGGER disability_certificate_no_truncate BEFORE TRUNCATE ON disability_certificate FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano');
