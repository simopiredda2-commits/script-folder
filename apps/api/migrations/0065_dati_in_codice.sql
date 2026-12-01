ALTER TYPE "public"."care_plan_activity" ADD VALUE 'exam';--> statement-breakpoint
CREATE TABLE "anamnesis_count" (
	"entry_id" uuid NOT NULL,
	"code" text NOT NULL,
	"value" smallint NOT NULL,
	CONSTRAINT "anamnesis_count_entry_id_code_pk" PRIMARY KEY("entry_id","code")
);
--> statement-breakpoint
ALTER TABLE "lab_result_detail" ADD COLUMN "loinc_code" text;--> statement-breakpoint
ALTER TABLE "lab_result_detail" ADD COLUMN "loinc_description" text;--> statement-breakpoint
ALTER TABLE "vaccination_detail" ADD COLUMN "aic_code" text;--> statement-breakpoint
ALTER TABLE "vaccination_detail" ADD COLUMN "atc_code" text;--> statement-breakpoint
ALTER TABLE "anamnesis_count" ADD CONSTRAINT "anamnesis_count_entry_id_clinical_entry_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."clinical_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Aggiunto a mano: un numero della storia ostetrica non è negativo (D310).
ALTER TABLE "anamnesis_count" ADD CONSTRAINT "anamnesis_count_value_check" CHECK ("value" >= 0);--> statement-breakpoint
-- Aggiunto a mano, come per le voci delle sezioni del caso 476 (0064): storico e divieto di cancellazione. La voce dell'anamnesi si annulla con un motivo, i suoi numeri restano.
CREATE TRIGGER anamnesis_count_history AFTER INSERT OR UPDATE ON anamnesis_count
  FOR EACH ROW EXECUTE FUNCTION mmg_record_change();--> statement-breakpoint
CREATE TRIGGER anamnesis_count_no_delete BEFORE DELETE ON anamnesis_count
  FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano: si annullano con un motivo');--> statement-breakpoint
CREATE TRIGGER anamnesis_count_no_truncate BEFORE TRUNCATE ON anamnesis_count
  FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano');
