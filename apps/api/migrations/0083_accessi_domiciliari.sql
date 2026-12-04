CREATE TABLE "home_visit_detail" (
	"entry_id" uuid PRIMARY KEY NOT NULL,
	"archive_id" uuid NOT NULL,
	"start_time" text NOT NULL,
	"end_time" text NOT NULL,
	"care_type" text,
	"care_name" text,
	"items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"catalog_version" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "home_visit_detail" ADD CONSTRAINT "home_visit_detail_entry_id_clinical_entry_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."clinical_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "home_visit_detail" ADD CONSTRAINT "home_visit_detail_archive_id_archive_id_fk" FOREIGN KEY ("archive_id") REFERENCES "public"."archive"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "home_visit_detail_archive_id_index" ON "home_visit_detail" USING btree ("archive_id");--> statement-breakpoint
-- Aggiunto a mano, come per le voci delle sezioni del Profilo (0064): storico e divieto di cancellazione per gli accessi a domicilio (D353). La nota del diario si annulla con un motivo.
DO $$
BEGIN
  EXECUTE format(
    'CREATE TRIGGER %I AFTER INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION mmg_record_change()',
    'home_visit_detail_history', 'home_visit_detail');
  EXECUTE format(
    'CREATE TRIGGER %I BEFORE DELETE ON %I FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change(%L)',
    'home_visit_detail_no_delete', 'home_visit_detail', 'I dati dei pazienti non si cancellano: si annullano con un motivo');
  EXECUTE format(
    'CREATE TRIGGER %I BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change(%L)',
    'home_visit_detail_no_truncate', 'home_visit_detail', 'I dati dei pazienti non si cancellano');
END $$;
