CREATE TABLE "ref_occupational_disease" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "ref_occupational_disease_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"dataset_id" uuid NOT NULL,
	"list" text NOT NULL,
	"group" text NOT NULL,
	"group_title" text NOT NULL,
	"agent_number" text NOT NULL,
	"agent" text,
	"work" text,
	"section" text,
	"heading" text,
	"disease" text,
	"code" text NOT NULL,
	"printed_code" text,
	"icd10" text,
	"position" integer NOT NULL,
	"pdf_page" integer,
	"transcription_note" text,
	"decree_note" text
);
--> statement-breakpoint
ALTER TABLE "ref_occupational_disease" ADD CONSTRAINT "ref_occupational_disease_dataset_id_reference_dataset_id_fk" FOREIGN KEY ("dataset_id") REFERENCES "public"."reference_dataset"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ref_occupational_disease_dataset_id_code_index" ON "ref_occupational_disease" USING btree ("dataset_id","code");--> statement-breakpoint
CREATE INDEX "ref_occupational_disease_dataset_id_position_index" ON "ref_occupational_disease" USING btree ("dataset_id","position");--> statement-breakpoint
-- L'elenco delle malattie dell'art. 139 (D320) come le altre banche dati: ogni importazione è una versione che non si cambia.
CREATE TRIGGER ref_occupational_disease_immutable BEFORE UPDATE OR DELETE ON ref_occupational_disease
  FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('Le banche dati importate non si modificano e non si cancellano: si importa una versione nuova');--> statement-breakpoint
CREATE TRIGGER ref_occupational_disease_no_truncate BEFORE TRUNCATE ON ref_occupational_disease
  FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('Le banche dati importate non si svuotano');
