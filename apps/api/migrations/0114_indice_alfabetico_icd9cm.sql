CREATE TABLE "ref_diagnosis_alphabetic" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "ref_diagnosis_alphabetic_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"dataset_id" uuid NOT NULL,
	"identifier" text NOT NULL,
	"parent_identifier" text,
	"level" integer NOT NULL,
	"term" text NOT NULL,
	"codes" text,
	"reference" text,
	"note" text,
	"table_name" text,
	"pdf_page" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ref_diagnosis_alphabetic" ADD CONSTRAINT "ref_diagnosis_alphabetic_dataset_id_reference_dataset_id_fk" FOREIGN KEY ("dataset_id") REFERENCES "public"."reference_dataset"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ref_diagnosis_alphabetic_dataset_id_identifier_index" ON "ref_diagnosis_alphabetic" USING btree ("dataset_id","identifier");--> statement-breakpoint
-- Aggiunto a mano, come le altre banche dati (0006, 0029, 0066): le versioni importate non si modificano e non si cancellano.
CREATE TRIGGER ref_diagnosis_alphabetic_immutable BEFORE UPDATE OR DELETE ON ref_diagnosis_alphabetic
  FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('Le banche dati importate non si modificano e non si cancellano: si importa una versione nuova');
--> statement-breakpoint
CREATE TRIGGER ref_diagnosis_alphabetic_no_truncate BEFORE TRUNCATE ON ref_diagnosis_alphabetic
  FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('Le banche dati importate non si svuotano');
