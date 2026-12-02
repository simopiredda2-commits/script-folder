CREATE TABLE "ref_inail_asl" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "ref_inail_asl_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"dataset_id" uuid NOT NULL,
	"province_abbr" text,
	"istat_code" text NOT NULL,
	"name" text NOT NULL,
	"asl_code" text NOT NULL,
	"asl_name" text
);
--> statement-breakpoint
CREATE TABLE "ref_inail_municipality" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "ref_inail_municipality_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"dataset_id" uuid NOT NULL,
	"province_abbr" text,
	"istat_code" text NOT NULL,
	"name" text NOT NULL,
	"cadastral_code" text NOT NULL,
	"valid_from" date NOT NULL,
	"valid_to" date,
	"status" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ref_inail_nation" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "ref_inail_nation_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"dataset_id" uuid NOT NULL,
	"code" text NOT NULL,
	"nation" text NOT NULL,
	"citizenship" text
);
--> statement-breakpoint
CREATE TABLE "ref_inail_postal_code" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "ref_inail_postal_code_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"dataset_id" uuid NOT NULL,
	"province_abbr" text,
	"istat_code" text NOT NULL,
	"name" text NOT NULL,
	"postal_code" text NOT NULL,
	"branch_code" text,
	"branch_name" text
);
--> statement-breakpoint
ALTER TABLE "ref_inail_asl" ADD CONSTRAINT "ref_inail_asl_dataset_id_reference_dataset_id_fk" FOREIGN KEY ("dataset_id") REFERENCES "public"."reference_dataset"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ref_inail_municipality" ADD CONSTRAINT "ref_inail_municipality_dataset_id_reference_dataset_id_fk" FOREIGN KEY ("dataset_id") REFERENCES "public"."reference_dataset"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ref_inail_nation" ADD CONSTRAINT "ref_inail_nation_dataset_id_reference_dataset_id_fk" FOREIGN KEY ("dataset_id") REFERENCES "public"."reference_dataset"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ref_inail_postal_code" ADD CONSTRAINT "ref_inail_postal_code_dataset_id_reference_dataset_id_fk" FOREIGN KEY ("dataset_id") REFERENCES "public"."reference_dataset"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ref_inail_asl_dataset_id_istat_code_index" ON "ref_inail_asl" USING btree ("dataset_id","istat_code");--> statement-breakpoint
CREATE INDEX "ref_inail_municipality_dataset_id_istat_code_index" ON "ref_inail_municipality" USING btree ("dataset_id","istat_code");--> statement-breakpoint
CREATE INDEX "ref_inail_nation_dataset_id_code_index" ON "ref_inail_nation" USING btree ("dataset_id","code");--> statement-breakpoint
CREATE INDEX "ref_inail_postal_code_dataset_id_istat_code_index" ON "ref_inail_postal_code" USING btree ("dataset_id","istat_code");
--> statement-breakpoint
-- Le tabelle dell'INAIL (D318) come le altre banche dati: ogni importazione è una versione che non si cambia.
CREATE TRIGGER ref_inail_municipality_immutable BEFORE UPDATE OR DELETE ON ref_inail_municipality
  FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('Le banche dati importate non si modificano e non si cancellano: si importa una versione nuova');--> statement-breakpoint
CREATE TRIGGER ref_inail_municipality_no_truncate BEFORE TRUNCATE ON ref_inail_municipality
  FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('Le banche dati importate non si svuotano');--> statement-breakpoint
CREATE TRIGGER ref_inail_asl_immutable BEFORE UPDATE OR DELETE ON ref_inail_asl
  FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('Le banche dati importate non si modificano e non si cancellano: si importa una versione nuova');--> statement-breakpoint
CREATE TRIGGER ref_inail_asl_no_truncate BEFORE TRUNCATE ON ref_inail_asl
  FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('Le banche dati importate non si svuotano');--> statement-breakpoint
CREATE TRIGGER ref_inail_postal_code_immutable BEFORE UPDATE OR DELETE ON ref_inail_postal_code
  FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('Le banche dati importate non si modificano e non si cancellano: si importa una versione nuova');--> statement-breakpoint
CREATE TRIGGER ref_inail_postal_code_no_truncate BEFORE TRUNCATE ON ref_inail_postal_code
  FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('Le banche dati importate non si svuotano');--> statement-breakpoint
CREATE TRIGGER ref_inail_nation_immutable BEFORE UPDATE OR DELETE ON ref_inail_nation
  FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('Le banche dati importate non si modificano e non si cancellano: si importa una versione nuova');--> statement-breakpoint
CREATE TRIGGER ref_inail_nation_no_truncate BEFORE TRUNCATE ON ref_inail_nation
  FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('Le banche dati importate non si svuotano');
