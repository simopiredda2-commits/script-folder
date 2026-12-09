CREATE TYPE "public"."screening_program" AS ENUM('breast', 'cervix', 'colorectal');--> statement-breakpoint
CREATE TYPE "public"."screening_result" AS ENUM('negative', 'positive', 'inadequate');--> statement-breakpoint
CREATE TYPE "public"."screening_test" AS ENUM('mammography', 'hpv_test', 'pap_test', 'fecal_occult_blood', 'sigmoidoscopy', 'follow_up');--> statement-breakpoint
CREATE TYPE "public"."work_insured_kind" AS ENUM('employee', 'self_employed', 'other');--> statement-breakpoint
CREATE TYPE "public"."work_sector" AS ENUM('agriculture', 'industry', 'crafts', 'services', 'public_administration');--> statement-breakpoint
ALTER TYPE "public"."clinical_entry_kind" ADD VALUE 'screening';--> statement-breakpoint
ALTER TYPE "public"."clinical_entry_kind" ADD VALUE 'work';--> statement-breakpoint
CREATE TABLE "screening_detail" (
	"entry_id" uuid PRIMARY KEY NOT NULL,
	"program" "screening_program" NOT NULL,
	"test" "screening_test" NOT NULL,
	"test_name" text,
	"result" "screening_result"
);
--> statement-breakpoint
CREATE TABLE "work_detail" (
	"entry_id" uuid PRIMARY KEY NOT NULL,
	"employer" text NOT NULL,
	"started_on" date,
	"ended_on" date,
	"insured_kind" "work_insured_kind" NOT NULL,
	"insured_other" text,
	"street" text,
	"street_number" text,
	"postal_code" text,
	"istat_code" text,
	"sector" "work_sector",
	"subsector" text,
	"task" text,
	"exposures" text
);
--> statement-breakpoint
ALTER TABLE "screening_detail" ADD CONSTRAINT "screening_detail_entry_id_clinical_entry_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."clinical_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_detail" ADD CONSTRAINT "work_detail_entry_id_clinical_entry_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."clinical_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Aggiunto a mano, come in 0064: storico e divieto di cancellazione per le voci nuove di D420 (screening oncologici, lavoro ed esposizioni). Le voci si annullano con un motivo.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['screening_detail', 'work_detail'] LOOP
    EXECUTE format(
      'CREATE TRIGGER %I AFTER INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION mmg_record_change()',
      t || '_history', t);
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE DELETE ON %I FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change(%L)',
      t || '_no_delete', t, 'I dati dei pazienti non si cancellano: si annullano con un motivo');
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change(%L)',
      t || '_no_truncate', t, 'I dati dei pazienti non si cancellano');
  END LOOP;
END $$;
