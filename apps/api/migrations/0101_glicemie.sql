CREATE TYPE "public"."glucose_source" AS ENUM('diary', 'device', 'file');--> statement-breakpoint
ALTER TYPE "public"."clinical_entry_kind" ADD VALUE 'glucose_diary';--> statement-breakpoint
CREATE TABLE "glucose_diary_detail" (
	"entry_id" uuid PRIMARY KEY NOT NULL,
	"source" "glucose_source" NOT NULL,
	"device" text,
	"readings" jsonb NOT NULL,
	CONSTRAINT "glucose_diary_detail_readings" CHECK (CASE WHEN jsonb_typeof("glucose_diary_detail"."readings") = 'array' THEN jsonb_array_length("glucose_diary_detail"."readings") BETWEEN 1 AND 1000 ELSE false END)
);
--> statement-breakpoint
ALTER TABLE "glucose_diary_detail" ADD CONSTRAINT "glucose_diary_detail_entry_id_clinical_entry_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."clinical_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Aggiunto a mano, come in 0064, 0098, 0099 e 0100: storico e divieto di cancellazione per le glicemie del paziente (D424). Le voci si annullano con un motivo.
CREATE TRIGGER glucose_diary_detail_history AFTER INSERT OR UPDATE ON glucose_diary_detail FOR EACH ROW EXECUTE FUNCTION mmg_record_change();--> statement-breakpoint
CREATE TRIGGER glucose_diary_detail_no_delete BEFORE DELETE ON glucose_diary_detail FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano: si annullano con un motivo');--> statement-breakpoint
CREATE TRIGGER glucose_diary_detail_no_truncate BEFORE TRUNCATE ON glucose_diary_detail FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano');
