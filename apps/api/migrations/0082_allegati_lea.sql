CREATE TABLE "ref_lea_list" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "ref_lea_list_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"dataset_id" uuid NOT NULL,
	"annex" text NOT NULL,
	"section" text NOT NULL,
	"subsection" text,
	"group" text,
	"entry_type" text NOT NULL,
	"marker" text,
	"code" text,
	"description" text NOT NULL,
	"condition" text,
	"note" text,
	"position" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ref_lea_list" ADD CONSTRAINT "ref_lea_list_dataset_id_reference_dataset_id_fk" FOREIGN KEY ("dataset_id") REFERENCES "public"."reference_dataset"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ref_lea_list_dataset_id_annex_position_index" ON "ref_lea_list" USING btree ("dataset_id","annex","position");--> statement-breakpoint
-- Gli allegati 4A, 9 e 10 del DPCM LEA (D350) come le altre banche dati: ogni importazione è una versione che non si cambia.
CREATE TRIGGER ref_lea_list_immutable BEFORE UPDATE OR DELETE ON ref_lea_list
  FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('Le banche dati importate non si modificano e non si cancellano: si importa una versione nuova');--> statement-breakpoint
CREATE TRIGGER ref_lea_list_no_truncate BEFORE TRUNCATE ON ref_lea_list
  FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('Le banche dati importate non si svuotano');
