CREATE TYPE "public"."work_injury_status" AS ENUM('draft', 'sending', 'sent', 'error', 'file', 'discarded');--> statement-breakpoint
CREATE TABLE "work_injury_certificate" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"patient_id" uuid NOT NULL,
	"archive_id" uuid NOT NULL,
	"doctor_user_id" uuid NOT NULL,
	"status" "work_injury_status" DEFAULT 'draft' NOT NULL,
	"identifier" text NOT NULL,
	"type" text NOT NULL,
	"visit_date" date NOT NULL,
	"first_id" uuid,
	"content" jsonb NOT NULL,
	"file_id" uuid,
	"protocol" text,
	"sent_on" date,
	"protocol_recorded_at" timestamp with time zone,
	"protocol_recorded_by" uuid,
	"discard_reason" text,
	"discarded_at" timestamp with time zone,
	"discarded_by" uuid,
	"prepared_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "work_injury_file" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"studio_id" uuid NOT NULL,
	"archive_id" uuid NOT NULL,
	"doctor_user_id" uuid NOT NULL,
	"file_name" text NOT NULL,
	"xml" text NOT NULL,
	"sha256" text NOT NULL,
	"bytes" integer NOT NULL,
	"certificates" integer NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "work_injury_file_item" (
	"file_id" uuid NOT NULL,
	"certificate_id" uuid NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "work_injury_file_item_file_id_certificate_id_pk" PRIMARY KEY("file_id","certificate_id")
);
--> statement-breakpoint
ALTER TABLE "doctor_profile" ADD COLUMN "work_injury_first_number" integer;--> statement-breakpoint
ALTER TABLE "work_injury_certificate" ADD CONSTRAINT "work_injury_certificate_patient_id_patient_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patient"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_injury_certificate" ADD CONSTRAINT "work_injury_certificate_archive_id_archive_id_fk" FOREIGN KEY ("archive_id") REFERENCES "public"."archive"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_injury_certificate" ADD CONSTRAINT "work_injury_certificate_doctor_user_id_app_user_id_fk" FOREIGN KEY ("doctor_user_id") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_injury_certificate" ADD CONSTRAINT "work_injury_certificate_first_id_work_injury_certificate_id_fk" FOREIGN KEY ("first_id") REFERENCES "public"."work_injury_certificate"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_injury_certificate" ADD CONSTRAINT "work_injury_certificate_file_id_work_injury_file_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."work_injury_file"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_injury_certificate" ADD CONSTRAINT "work_injury_certificate_protocol_recorded_by_app_user_id_fk" FOREIGN KEY ("protocol_recorded_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_injury_certificate" ADD CONSTRAINT "work_injury_certificate_discarded_by_app_user_id_fk" FOREIGN KEY ("discarded_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_injury_certificate" ADD CONSTRAINT "work_injury_certificate_prepared_by_app_user_id_fk" FOREIGN KEY ("prepared_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_injury_file" ADD CONSTRAINT "work_injury_file_studio_id_studio_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studio"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_injury_file" ADD CONSTRAINT "work_injury_file_archive_id_archive_id_fk" FOREIGN KEY ("archive_id") REFERENCES "public"."archive"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_injury_file" ADD CONSTRAINT "work_injury_file_doctor_user_id_app_user_id_fk" FOREIGN KEY ("doctor_user_id") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_injury_file" ADD CONSTRAINT "work_injury_file_created_by_app_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_injury_file_item" ADD CONSTRAINT "work_injury_file_item_file_id_work_injury_file_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."work_injury_file"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_injury_file_item" ADD CONSTRAINT "work_injury_file_item_certificate_id_work_injury_certificate_id_fk" FOREIGN KEY ("certificate_id") REFERENCES "public"."work_injury_certificate"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "work_injury_certificate_patient_id_index" ON "work_injury_certificate" USING btree ("patient_id");--> statement-breakpoint
CREATE UNIQUE INDEX "work_injury_certificate_doctor_identifier_key" ON "work_injury_certificate" USING btree ("doctor_user_id","identifier");--> statement-breakpoint
CREATE INDEX "work_injury_file_archive_id_index" ON "work_injury_file" USING btree ("archive_id");--> statement-breakpoint
CREATE INDEX "work_injury_file_doctor_user_id_index" ON "work_injury_file" USING btree ("doctor_user_id");--> statement-breakpoint
CREATE INDEX "work_injury_file_item_certificate_id_index" ON "work_injury_file_item" USING btree ("certificate_id");--> statement-breakpoint
-- Aggiunto a mano (D318): il certificato come gli altri dati dei pazienti, con lo storico e senza
-- cancellazioni; un certificato mai inviato si scarta con il motivo. Il file per l'INAIL e i suoi
-- certificati restano come sono stati scritti.
ALTER TABLE "work_injury_certificate" ADD CONSTRAINT "work_injury_certificate_type_check" CHECK ("type" IN ('P', 'C', 'D'));--> statement-breakpoint
CREATE TRIGGER work_injury_certificate_history AFTER INSERT OR UPDATE ON work_injury_certificate FOR EACH ROW EXECUTE FUNCTION mmg_record_change();--> statement-breakpoint
CREATE TRIGGER work_injury_certificate_no_delete BEFORE DELETE ON work_injury_certificate FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano: un certificato mai inviato si scarta con il motivo');--> statement-breakpoint
CREATE TRIGGER work_injury_certificate_no_truncate BEFORE TRUNCATE ON work_injury_certificate FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano');--> statement-breakpoint
CREATE TRIGGER work_injury_file_immutable BEFORE UPDATE OR DELETE ON work_injury_file
  FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('I file per l''INAIL non si modificano e non si cancellano');--> statement-breakpoint
CREATE TRIGGER work_injury_file_no_truncate BEFORE TRUNCATE ON work_injury_file
  FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('I file per l''INAIL non si svuotano');--> statement-breakpoint
CREATE TRIGGER work_injury_file_item_immutable BEFORE UPDATE OR DELETE ON work_injury_file_item
  FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('I certificati di un file per l''INAIL non si modificano e non si cancellano');--> statement-breakpoint
CREATE TRIGGER work_injury_file_item_no_truncate BEFORE TRUNCATE ON work_injury_file_item
  FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('I file per l''INAIL non si svuotano');
--> statement-breakpoint
ALTER TABLE "doctor_profile" ADD CONSTRAINT "doctor_profile_work_injury_first_number_check" CHECK ("work_injury_first_number" IS NULL OR "work_injury_first_number" >= 1);
