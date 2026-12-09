CREATE TYPE "public"."anticoagulant_dose_unit" AS ENUM('tablet', 'mg');--> statement-breakpoint
CREATE TYPE "public"."inr_source" AS ENUM('lab', 'studio', 'patient');--> statement-breakpoint
ALTER TYPE "public"."clinical_entry_kind" ADD VALUE 'anticoagulation';--> statement-breakpoint
CREATE TABLE "anticoagulation_detail" (
	"entry_id" uuid PRIMARY KEY NOT NULL,
	"therapy_id" uuid,
	"drug_name" text NOT NULL,
	"inr" numeric NOT NULL,
	"inr_source" "inr_source" NOT NULL,
	"lab_result_entry_id" uuid,
	"target_low" numeric,
	"target_high" numeric,
	"dose_unit" "anticoagulant_dose_unit" NOT NULL,
	"doses" jsonb NOT NULL,
	"next_control_on" date NOT NULL,
	CONSTRAINT "anticoagulation_detail_inr" CHECK ("anticoagulation_detail"."inr" > 0),
	CONSTRAINT "anticoagulation_detail_target" CHECK (("anticoagulation_detail"."target_low" IS NULL) = ("anticoagulation_detail"."target_high" IS NULL) AND ("anticoagulation_detail"."target_low" IS NULL OR "anticoagulation_detail"."target_low" < "anticoagulation_detail"."target_high")),
	CONSTRAINT "anticoagulation_detail_lab" CHECK ("anticoagulation_detail"."lab_result_entry_id" IS NULL OR "anticoagulation_detail"."inr_source" = 'lab')
);
--> statement-breakpoint
ALTER TABLE "anticoagulation_detail" ADD CONSTRAINT "anticoagulation_detail_entry_id_clinical_entry_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."clinical_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "anticoagulation_detail" ADD CONSTRAINT "anticoagulation_detail_therapy_id_therapy_id_fk" FOREIGN KEY ("therapy_id") REFERENCES "public"."therapy"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "anticoagulation_detail" ADD CONSTRAINT "anticoagulation_detail_lab_result_entry_id_clinical_entry_id_fk" FOREIGN KEY ("lab_result_entry_id") REFERENCES "public"."clinical_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Aggiunto a mano, come in 0064, 0098 e 0099: storico e divieto di cancellazione per i controlli della TAO (D422). Le voci si annullano con un motivo.
CREATE TRIGGER anticoagulation_detail_history AFTER INSERT OR UPDATE ON anticoagulation_detail FOR EACH ROW EXECUTE FUNCTION mmg_record_change();--> statement-breakpoint
CREATE TRIGGER anticoagulation_detail_no_delete BEFORE DELETE ON anticoagulation_detail FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano: si annullano con un motivo');--> statement-breakpoint
CREATE TRIGGER anticoagulation_detail_no_truncate BEFORE TRUNCATE ON anticoagulation_detail FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano');
