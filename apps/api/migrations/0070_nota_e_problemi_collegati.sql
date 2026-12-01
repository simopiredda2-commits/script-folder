CREATE TABLE "patient_note" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seq" bigint GENERATED ALWAYS AS IDENTITY (sequence name "patient_note_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"patient_id" uuid NOT NULL,
	"text" text NOT NULL,
	"author_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "clinical_entry" ADD COLUMN "linked_problem_ids" uuid[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "patient_note" ADD CONSTRAINT "patient_note_patient_id_patient_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patient"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "patient_note" ADD CONSTRAINT "patient_note_author_user_id_app_user_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "patient_note_patient_id_seq_index" ON "patient_note" USING btree ("patient_id","seq");--> statement-breakpoint
-- Aggiunto a mano (D315): la nota del paziente ha lo storico di ogni versione e non si cambia né si cancella; si salva una versione nuova.
CREATE TRIGGER patient_note_history AFTER INSERT ON patient_note FOR EACH ROW EXECUTE FUNCTION mmg_record_change();--> statement-breakpoint
CREATE TRIGGER patient_note_immutable BEFORE UPDATE ON patient_note FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('Le versioni della nota non si cambiano: se ne salva una nuova');--> statement-breakpoint
CREATE TRIGGER patient_note_no_delete BEFORE DELETE ON patient_note FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano: la nota si cambia con una versione nuova');--> statement-breakpoint
CREATE TRIGGER patient_note_no_truncate BEFORE TRUNCATE ON patient_note FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano');
