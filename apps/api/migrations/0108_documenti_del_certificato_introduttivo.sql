ALTER TABLE "attachment" DROP CONSTRAINT "attachment_one_owner";--> statement-breakpoint
ALTER TABLE "attachment" ADD COLUMN "disability_certificate_id" uuid;--> statement-breakpoint
ALTER TABLE "attachment" ADD COLUMN "disability_certificate_role" text;--> statement-breakpoint
ALTER TABLE "attachment" ADD CONSTRAINT "attachment_disability_certificate_id_disability_certificate_id_fk" FOREIGN KEY ("disability_certificate_id") REFERENCES "public"."disability_certificate"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "attachment_disability_certificate_id_index" ON "attachment" USING btree ("disability_certificate_id");--> statement-breakpoint
CREATE UNIQUE INDEX "attachment_sending_document_open" ON "attachment" USING btree ("disability_certificate_id","disability_certificate_role") WHERE "attachment"."disability_certificate_id" is not null and "attachment"."removed_at" is null;--> statement-breakpoint
ALTER TABLE "attachment" ADD CONSTRAINT "attachment_one_owner" CHECK (num_nonnulls("attachment"."entry_id", "attachment"."therapy_id", "attachment"."item_key", "attachment"."disability_certificate_id") = 1
        and ("attachment"."item_key" is null) = ("attachment"."item_kind" is null)
        and ("attachment"."item_key" is null) = ("attachment"."item_label" is null)
        and ("attachment"."item_kind" is null or "attachment"."item_kind" in ('farmaco', 'prestazione'))
        and ("attachment"."disability_certificate_id" is null) = ("attachment"."disability_certificate_role" is null)
        and ("attachment"."disability_certificate_role" is null
          or "attachment"."disability_certificate_role" in ('inps_certificate', 'signed_receipt')));--> statement-breakpoint
-- Aggiunto a mano (D437): i documenti dell'invio di un certificato medico introduttivo, cioè il
-- certificato scaricato dal servizio dell'INPS e la ricevuta firmata dal paziente. Si allegano a un
-- certificato inviato dello stesso paziente, non si spostano in un'altra cartella e non si
-- cancellano; il resto come per gli altri allegati.
CREATE OR REPLACE FUNCTION mmg_attachment_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  changeable text[] := ARRAY['filename', 'removed_at', 'removed_by', 'remove_reason'];
  moved text[] := ARRAY['patient_id', 'entry_id', 'therapy_id', 'item_kind', 'item_key', 'item_label', 'moved_at', 'moved_by'];
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.removed_at IS NOT NULL THEN
      RAISE EXCEPTION 'Un allegato nuovo non nasce tolto' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF NEW.entry_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM clinical_entry WHERE id = NEW.entry_id AND patient_id = NEW.patient_id
    ) THEN
      RAISE EXCEPTION 'L''allegato e la voce sono di pazienti diversi' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF NEW.therapy_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM therapy WHERE id = NEW.therapy_id AND patient_id = NEW.patient_id
    ) THEN
      RAISE EXCEPTION 'L''allegato e la terapia sono di pazienti diversi' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF NEW.disability_certificate_id IS NOT NULL THEN
      IF NOT EXISTS (
        SELECT 1 FROM disability_certificate
         WHERE id = NEW.disability_certificate_id AND patient_id = NEW.patient_id
      ) THEN
        RAISE EXCEPTION 'L''allegato e il certificato sono di pazienti diversi' USING ERRCODE = 'insufficient_privilege';
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM disability_certificate
         WHERE id = NEW.disability_certificate_id AND status = 'sent'
      ) THEN
        RAISE EXCEPTION 'I documenti dell''invio si allegano a un certificato inviato' USING ERRCODE = 'insufficient_privilege';
      END IF;
    END IF;
    RETURN NEW;
  END IF;
  IF mmg_attachment_move_open(OLD.id, OLD.patient_id) THEN
    IF OLD.disability_certificate_id IS NOT NULL THEN
      RAISE EXCEPTION 'Un documento dell''invio di un certificato non si sposta' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF OLD.removed_at IS NOT NULL OR NEW.removed_at IS NOT NULL THEN
      RAISE EXCEPTION 'Un allegato tolto non si sposta' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF NEW.patient_id = OLD.patient_id OR NEW.moved_at IS NULL THEN
      RAISE EXCEPTION 'Lo spostamento porta l''allegato nella cartella di un altro paziente, con chi e quando' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF (to_jsonb(NEW) - moved) IS DISTINCT FROM (to_jsonb(OLD) - moved) THEN
      RAISE EXCEPTION 'Lo spostamento cambia solo la cartella e la voce dell''allegato' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF NEW.entry_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM clinical_entry WHERE id = NEW.entry_id AND patient_id = NEW.patient_id
    ) THEN
      RAISE EXCEPTION 'L''allegato e la voce sono di pazienti diversi' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF NEW.therapy_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM therapy WHERE id = NEW.therapy_id AND patient_id = NEW.patient_id
    ) THEN
      RAISE EXCEPTION 'L''allegato e la terapia sono di pazienti diversi' USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN NEW;
  END IF;
  IF (to_jsonb(NEW) - changeable) IS DISTINCT FROM (to_jsonb(OLD) - changeable) THEN
    RAISE EXCEPTION 'Di un allegato si cambiano solo il nome e lo stato «tolto»' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF OLD.removed_at IS NOT NULL AND to_jsonb(NEW) IS DISTINCT FROM to_jsonb(OLD) THEN
    RAISE EXCEPTION 'Un allegato tolto non si cambia più' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION mmg_attachment_delete_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.removed_at IS NULL AND OLD.disability_certificate_id IS NULL
     AND mmg_attachment_move_open(OLD.id, OLD.patient_id)
     AND NOT EXISTS (SELECT 1 FROM attachment_content c WHERE c.attachment_id = OLD.id) THEN
    RETURN OLD;
  END IF;
  PERFORM mmg_forbid(TG_ARGV[0]);
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION mmg_attachment_content_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND EXISTS (
    SELECT 1 FROM attachment a
     WHERE a.id = OLD.attachment_id AND a.removed_at IS NULL
       AND a.disability_certificate_id IS NULL
       AND mmg_attachment_move_open(a.id, a.patient_id)
  ) THEN
    RETURN OLD;
  END IF;
  PERFORM mmg_forbid(TG_ARGV[0]);
  RETURN NULL;
END $$;
