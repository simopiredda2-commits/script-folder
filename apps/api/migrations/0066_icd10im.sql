CREATE TABLE "ref_diagnosis_icd10im" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "ref_diagnosis_icd10im_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"dataset_id" uuid NOT NULL,
	"identifier" text NOT NULL,
	"code" text NOT NULL,
	"description" text NOT NULL,
	"level" text NOT NULL,
	"parent_code" text,
	"terminal" boolean NOT NULL,
	"dagger" text NOT NULL,
	"asterisk" boolean NOT NULL,
	"included_terms" text,
	"excluded_terms" text,
	"notes" text,
	"validity_from" date NOT NULL,
	"validity_to" date NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ref_icd10im_transcoding" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "ref_icd10im_transcoding_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"dataset_id" uuid NOT NULL,
	"identifier" text NOT NULL,
	"icd9_code" text NOT NULL,
	"icd9_title" text,
	"icd10_code" text NOT NULL,
	"icd10_title" text,
	"validity_from" date NOT NULL,
	"validity_to" date NOT NULL
);
--> statement-breakpoint
ALTER TABLE "problem_detail" ADD COLUMN "icd9_output_code" text;--> statement-breakpoint
ALTER TABLE "ref_diagnosis_icd10im" ADD CONSTRAINT "ref_diagnosis_icd10im_dataset_id_reference_dataset_id_fk" FOREIGN KEY ("dataset_id") REFERENCES "public"."reference_dataset"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ref_icd10im_transcoding" ADD CONSTRAINT "ref_icd10im_transcoding_dataset_id_reference_dataset_id_fk" FOREIGN KEY ("dataset_id") REFERENCES "public"."reference_dataset"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ref_diagnosis_icd10im_dataset_id_code_index" ON "ref_diagnosis_icd10im" USING btree ("dataset_id","code");--> statement-breakpoint
CREATE INDEX "ref_icd10im_transcoding_dataset_id_index" ON "ref_icd10im_transcoding" USING btree ("dataset_id");--> statement-breakpoint
-- Aggiunto a mano, come le altre banche dati (0006, 0029): le versioni importate non si modificano e non si cancellano.
CREATE TRIGGER ref_diagnosis_icd10im_immutable BEFORE UPDATE OR DELETE ON ref_diagnosis_icd10im
  FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('Le banche dati importate non si modificano e non si cancellano: si importa una versione nuova');
--> statement-breakpoint
CREATE TRIGGER ref_diagnosis_icd10im_no_truncate BEFORE TRUNCATE ON ref_diagnosis_icd10im
  FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('Le banche dati importate non si svuotano');
--> statement-breakpoint
CREATE TRIGGER ref_icd10im_transcoding_immutable BEFORE UPDATE OR DELETE ON ref_icd10im_transcoding
  FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('Le banche dati importate non si modificano e non si cancellano: si importa una versione nuova');
--> statement-breakpoint
CREATE TRIGGER ref_icd10im_transcoding_no_truncate BEFORE TRUNCATE ON ref_icd10im_transcoding
  FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('Le banche dati importate non si svuotano');
