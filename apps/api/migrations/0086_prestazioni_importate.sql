ALTER TABLE "ppip_record" ADD COLUMN "import_batch_id" uuid;--> statement-breakpoint
ALTER TABLE "ppip_record" ADD COLUMN "source_program" text;--> statement-breakpoint
ALTER TABLE "ppip_record" ADD COLUMN "reported_elsewhere" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "ppip_record" ADD CONSTRAINT "ppip_record_import_batch_id_import_batch_id_fk" FOREIGN KEY ("import_batch_id") REFERENCES "public"."import_batch"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ppip_record" ADD CONSTRAINT "ppip_record_reported_elsewhere_imported" CHECK (not "ppip_record"."reported_elsewhere" or "ppip_record"."import_batch_id" is not null);--> statement-breakpoint
-- D364: anche l'origine dell'importazione e «già rendicontata con un altro programma» non cambiano
-- dopo la scrittura, come gli altri dati della prestazione.
CREATE OR REPLACE FUNCTION mmg_ppip_record_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.report_id IS NOT NULL THEN
    RAISE EXCEPTION 'La prestazione è già partita con la distinta: la correzione si chiede all''ASL';
  END IF;
  IF OLD.status = 'annulled' THEN
    RAISE EXCEPTION 'La prestazione è annullata: non cambia più';
  END IF;
  IF (NEW.id, NEW.patient_id, NEW.archive_id, NEW.performed_on, NEW.code, NEW.section,
      NEW.description, NEW.authorization_required, NEW.unit_compensation, NEW.dataset_id,
      NEW.quantity, NEW.place, NEW.authorization_ref, NEW.notes, NEW.created_by, NEW.created_at,
      NEW.import_batch_id, NEW.source_program, NEW.reported_elsewhere)
     IS DISTINCT FROM
     (OLD.id, OLD.patient_id, OLD.archive_id, OLD.performed_on, OLD.code, OLD.section,
      OLD.description, OLD.authorization_required, OLD.unit_compensation, OLD.dataset_id,
      OLD.quantity, OLD.place, OLD.authorization_ref, OLD.notes, OLD.created_by, OLD.created_at,
      OLD.import_batch_id, OLD.source_program, OLD.reported_elsewhere) THEN
    RAISE EXCEPTION 'I dati di una prestazione aggiuntiva non si modificano: si annulla e si registra di nuovo';
  END IF;
  -- Una prestazione già rendicontata con l'altro programma non parte con una distinta di qui.
  IF NEW.reported_elsewhere AND (NEW.report_id IS NOT NULL OR NEW.sending_since IS NOT NULL) THEN
    RAISE EXCEPTION 'La prestazione è già stata rendicontata con un altro programma: non parte con la distinta';
  END IF;
  RETURN NEW;
END $$;
