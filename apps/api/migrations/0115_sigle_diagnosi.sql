CREATE TABLE "ref_diagnosis_abbreviation" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "ref_diagnosis_abbreviation_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"dataset_id" uuid NOT NULL,
	"abbreviation" text NOT NULL,
	"words" text NOT NULL,
	"source" text NOT NULL,
	"pdf_page" integer NOT NULL,
	"quote" text NOT NULL,
	"index_identifier" text NOT NULL,
	"index_code" text NOT NULL,
	"code" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ref_diagnosis_abbreviation" ADD CONSTRAINT "ref_diagnosis_abbreviation_dataset_id_reference_dataset_id_fk" FOREIGN KEY ("dataset_id") REFERENCES "public"."reference_dataset"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ref_diagnosis_abbreviation_dataset_id_abbreviation_index" ON "ref_diagnosis_abbreviation" USING btree ("dataset_id","abbreviation");--> statement-breakpoint
-- Aggiunto a mano, come le altre banche dati (0006, 0029, 0066, 0114): le versioni importate non si modificano e non si cancellano.
CREATE TRIGGER ref_diagnosis_abbreviation_immutable BEFORE UPDATE OR DELETE ON ref_diagnosis_abbreviation
  FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('Le banche dati importate non si modificano e non si cancellano: si importa una versione nuova');
--> statement-breakpoint
CREATE TRIGGER ref_diagnosis_abbreviation_no_truncate BEFORE TRUNCATE ON ref_diagnosis_abbreviation
  FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('Le banche dati importate non si svuotano');
