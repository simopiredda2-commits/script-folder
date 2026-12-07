ALTER TABLE "attachment" ALTER COLUMN "entry_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "attachment" ADD COLUMN "patient_id" uuid;--> statement-breakpoint
-- Gli allegati di prima sono tutti di una voce clinica (D121): il paziente è quello della voce.
UPDATE "attachment" a SET "patient_id" = e."patient_id" FROM "clinical_entry" e WHERE e."id" = a."entry_id";--> statement-breakpoint
ALTER TABLE "attachment" ALTER COLUMN "patient_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "attachment" ADD COLUMN "therapy_id" uuid;--> statement-breakpoint
ALTER TABLE "attachment" ADD COLUMN "item_kind" text;--> statement-breakpoint
ALTER TABLE "attachment" ADD COLUMN "item_key" text;--> statement-breakpoint
ALTER TABLE "attachment" ADD COLUMN "item_label" text;--> statement-breakpoint
ALTER TABLE "attachment" ADD COLUMN "created_by" uuid;--> statement-breakpoint
ALTER TABLE "attachment" ADD COLUMN "removed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "attachment" ADD COLUMN "removed_by" uuid;--> statement-breakpoint
ALTER TABLE "attachment" ADD COLUMN "remove_reason" text;--> statement-breakpoint
ALTER TABLE "therapy" ADD COLUMN "doctor_notes" text;--> statement-breakpoint
ALTER TABLE "therapy" ADD COLUMN "reminder_on" date;--> statement-breakpoint
ALTER TABLE "therapy" ADD COLUMN "reminder_done_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "therapy" ADD COLUMN "reminder_done_by" uuid;--> statement-breakpoint
ALTER TABLE "attachment" ADD CONSTRAINT "attachment_patient_id_patient_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patient"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attachment" ADD CONSTRAINT "attachment_therapy_id_therapy_id_fk" FOREIGN KEY ("therapy_id") REFERENCES "public"."therapy"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attachment" ADD CONSTRAINT "attachment_created_by_app_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attachment" ADD CONSTRAINT "attachment_removed_by_app_user_id_fk" FOREIGN KEY ("removed_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "therapy" ADD CONSTRAINT "therapy_reminder_done_by_app_user_id_fk" FOREIGN KEY ("reminder_done_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "attachment_patient_id_index" ON "attachment" USING btree ("patient_id");--> statement-breakpoint
CREATE INDEX "attachment_entry_id_index" ON "attachment" USING btree ("entry_id");--> statement-breakpoint
CREATE INDEX "attachment_therapy_id_index" ON "attachment" USING btree ("therapy_id");--> statement-breakpoint
CREATE INDEX "attachment_patient_id_item_kind_item_key_index" ON "attachment" USING btree ("patient_id","item_kind","item_key");--> statement-breakpoint
ALTER TABLE "attachment" ADD CONSTRAINT "attachment_one_owner" CHECK (num_nonnulls("attachment"."entry_id", "attachment"."therapy_id", "attachment"."item_key") = 1
        and ("attachment"."item_key" is null) = ("attachment"."item_kind" is null)
        and ("attachment"."item_key" is null) = ("attachment"."item_label" is null)
        and ("attachment"."item_kind" is null or "attachment"."item_kind" in ('farmaco', 'prestazione')));--> statement-breakpoint
ALTER TABLE "attachment" ADD CONSTRAINT "attachment_removed" CHECK (("attachment"."removed_at" is null) = ("attachment"."removed_by" is null)
        and ("attachment"."removed_at" is null) = ("attachment"."remove_reason" is null));--> statement-breakpoint

-- Allegati sulle voci (D376, D389): l'allegato non cambia paziente, voce né file; si cambiano solo il
-- nome che si vede e lo stato «tolto», una volta sola. Lo storico delle modifiche (change_history)
-- tiene il nome di prima; la cancellazione la vieta il registro (0002), come per le altre tabelle.
CREATE FUNCTION mmg_attachment_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  changeable text[] := ARRAY['filename', 'removed_at', 'removed_by', 'remove_reason'];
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
  IF (to_jsonb(NEW) - changeable) IS DISTINCT FROM (to_jsonb(OLD) - changeable) THEN
    RAISE EXCEPTION 'Di un allegato si cambiano solo il nome e lo stato «tolto»' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF OLD.removed_at IS NOT NULL AND to_jsonb(NEW) IS DISTINCT FROM to_jsonb(OLD) THEN
    RAISE EXCEPTION 'Un allegato tolto non si cambia più' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER attachment_guard BEFORE INSERT OR UPDATE ON "attachment"
  FOR EACH ROW EXECUTE FUNCTION mmg_attachment_guard();
