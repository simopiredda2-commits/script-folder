CREATE TABLE "attachment_flag" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"patient_id" uuid NOT NULL,
	"attachment_id" uuid NOT NULL,
	"flagged_at" timestamp with time zone NOT NULL,
	"flagged_by" uuid NOT NULL,
	"closed_at" timestamp with time zone,
	"closed_by" uuid,
	CONSTRAINT "attachment_flag_closed" CHECK (("attachment_flag"."closed_at" is null) = ("attachment_flag"."closed_by" is null))
);
--> statement-breakpoint
CREATE TABLE "attachment_trace" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"patient_id" uuid NOT NULL,
	"attachment_id" uuid NOT NULL,
	"therapy_id" uuid,
	"item_kind" text,
	"item_key" text,
	"item_label" text,
	"removed_at" timestamp with time zone NOT NULL,
	"removed_by" uuid NOT NULL,
	"remove_reason" text NOT NULL,
	CONSTRAINT "attachment_trace_one_owner" CHECK (num_nonnulls("attachment_trace"."therapy_id", "attachment_trace"."item_key") = 1
        and ("attachment_trace"."item_key" is null) = ("attachment_trace"."item_kind" is null)
        and ("attachment_trace"."item_key" is null) = ("attachment_trace"."item_label" is null)
        and ("attachment_trace"."item_kind" is null or "attachment_trace"."item_kind" in ('farmaco', 'prestazione')))
);
--> statement-breakpoint
ALTER TABLE "attachment" ADD COLUMN "moved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "attachment" ADD COLUMN "moved_by" uuid;--> statement-breakpoint
ALTER TABLE "attachment_flag" ADD CONSTRAINT "attachment_flag_patient_id_patient_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patient"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attachment_flag" ADD CONSTRAINT "attachment_flag_flagged_by_app_user_id_fk" FOREIGN KEY ("flagged_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attachment_flag" ADD CONSTRAINT "attachment_flag_closed_by_app_user_id_fk" FOREIGN KEY ("closed_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attachment_trace" ADD CONSTRAINT "attachment_trace_patient_id_patient_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patient"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attachment_trace" ADD CONSTRAINT "attachment_trace_therapy_id_therapy_id_fk" FOREIGN KEY ("therapy_id") REFERENCES "public"."therapy"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attachment_trace" ADD CONSTRAINT "attachment_trace_removed_by_app_user_id_fk" FOREIGN KEY ("removed_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "attachment_flag_patient_id_attachment_id_index" ON "attachment_flag" USING btree ("patient_id","attachment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "attachment_flag_open" ON "attachment_flag" USING btree ("patient_id","attachment_id") WHERE "attachment_flag"."closed_at" is null;--> statement-breakpoint
CREATE INDEX "attachment_trace_patient_id_index" ON "attachment_trace" USING btree ("patient_id");--> statement-breakpoint
CREATE INDEX "attachment_trace_attachment_id_index" ON "attachment_trace" USING btree ("attachment_id");--> statement-breakpoint
ALTER TABLE "attachment" ADD CONSTRAINT "attachment_moved_by_app_user_id_fk" FOREIGN KEY ("moved_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attachment" ADD CONSTRAINT "attachment_moved" CHECK (("attachment"."moved_at" is null) = ("attachment"."moved_by" is null));--> statement-breakpoint

-- «Sposta in un'altra cartella» (D394, punto 5; D397). Il documento finito nella cartella del
-- paziente sbagliato va, con la sua storia, nella cartella del paziente giusto; se il paziente
-- giusto non è fra gli assistiti dello studio, il file si cancella. Nella cartella sbagliata resta
-- solo la traccia. La traccia e la segnalazione sono dati dei pazienti: storico, nessuna
-- cancellazione; la traccia non cambia, la segnalazione si chiude una volta sola.
CREATE TRIGGER attachment_trace_history AFTER INSERT OR UPDATE ON attachment_trace FOR EACH ROW EXECUTE FUNCTION mmg_record_change();--> statement-breakpoint
CREATE TRIGGER attachment_trace_no_delete BEFORE DELETE ON attachment_trace FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano: si annullano con un motivo');--> statement-breakpoint
CREATE TRIGGER attachment_trace_no_truncate BEFORE TRUNCATE ON attachment_trace FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano');--> statement-breakpoint
CREATE TRIGGER attachment_trace_no_update BEFORE UPDATE ON attachment_trace FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('La traccia di un documento tolto non cambia');--> statement-breakpoint
CREATE TRIGGER attachment_flag_history AFTER INSERT OR UPDATE ON attachment_flag FOR EACH ROW EXECUTE FUNCTION mmg_record_change();--> statement-breakpoint
CREATE TRIGGER attachment_flag_no_delete BEFORE DELETE ON attachment_flag FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano: una segnalazione si chiude');--> statement-breakpoint
CREATE TRIGGER attachment_flag_no_truncate BEFORE TRUNCATE ON attachment_flag FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano');--> statement-breakpoint
CREATE FUNCTION mmg_attachment_flag_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.closed_at IS NOT NULL OR NEW.closed_at IS NULL
     OR (to_jsonb(NEW) - ARRAY['closed_at', 'closed_by']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['closed_at', 'closed_by']) THEN
    RAISE EXCEPTION 'Una segnalazione si chiude, una volta sola, e non cambia' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER attachment_flag_guard BEFORE UPDATE ON attachment_flag FOR EACH ROW EXECUTE FUNCTION mmg_attachment_flag_guard();--> statement-breakpoint

-- La porta: l'applicazione dichiara nella transazione l'allegato che sposta o cancella, con
-- set_config('app.attachment_move', id, true), dopo averne scritto la traccia nella cartella
-- sbagliata. Senza la dichiarazione o senza la traccia, l'allegato non cambia paziente, non cambia
-- voce e non si cancella, come prima.
CREATE FUNCTION mmg_attachment_move_open(a_id uuid, a_patient uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT coalesce(current_setting('app.attachment_move', true), '') = a_id::text
     AND EXISTS (SELECT 1 FROM attachment_trace t WHERE t.attachment_id = a_id AND t.patient_id = a_patient)
$$;
--> statement-breakpoint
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
    RETURN NEW;
  END IF;
  IF mmg_attachment_move_open(OLD.id, OLD.patient_id) THEN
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

-- Il file di chi non è fra gli assistiti dello studio si cancella, con la riga dell'allegato: solo
-- dalla porta, solo se non era già tolto, prima il contenuto e poi la riga.
CREATE FUNCTION mmg_attachment_delete_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.removed_at IS NULL AND mmg_attachment_move_open(OLD.id, OLD.patient_id)
     AND NOT EXISTS (SELECT 1 FROM attachment_content c WHERE c.attachment_id = OLD.id) THEN
    RETURN OLD;
  END IF;
  PERFORM mmg_forbid(TG_ARGV[0]);
  RETURN NULL;
END $$;
--> statement-breakpoint
DROP TRIGGER attachment_no_delete ON attachment;--> statement-breakpoint
CREATE TRIGGER attachment_no_delete BEFORE DELETE ON attachment FOR EACH ROW EXECUTE FUNCTION mmg_attachment_delete_guard('I dati dei pazienti non si cancellano: si annullano con un motivo');--> statement-breakpoint
CREATE FUNCTION mmg_attachment_content_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND EXISTS (
    SELECT 1 FROM attachment a
     WHERE a.id = OLD.attachment_id AND a.removed_at IS NULL
       AND mmg_attachment_move_open(a.id, a.patient_id)
  ) THEN
    RETURN OLD;
  END IF;
  PERFORM mmg_forbid(TG_ARGV[0]);
  RETURN NULL;
END $$;
--> statement-breakpoint
DROP TRIGGER attachment_content_immutable ON attachment_content;--> statement-breakpoint
CREATE TRIGGER attachment_content_immutable BEFORE UPDATE OR DELETE ON attachment_content FOR EACH ROW EXECUTE FUNCTION mmg_attachment_content_guard('Gli allegati non si modificano e non si cancellano');
