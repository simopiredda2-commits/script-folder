CREATE TABLE "attachment_review" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"patient_id" uuid NOT NULL,
	"attachment_id" uuid NOT NULL,
	"route" text NOT NULL,
	"chosen_at" timestamp with time zone NOT NULL,
	"chosen_by" uuid NOT NULL,
	"closed_at" timestamp with time zone,
	"closed_by" uuid,
	"outcome" text,
	CONSTRAINT "attachment_review_form" CHECK ("attachment_review"."route" in ('for_doctor', 'data_in_record')
        and ("attachment_review"."outcome" is null or "attachment_review"."outcome" in ('data_in_record', 'analyzed'))
        and ("attachment_review"."closed_at" is null) = ("attachment_review"."closed_by" is null)
        and ("attachment_review"."closed_at" is null) = ("attachment_review"."outcome" is null)
        and ("attachment_review"."route" = 'for_doctor' or "attachment_review"."closed_at" is null))
);
--> statement-breakpoint
CREATE TABLE "studio_report_words" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"studio_id" uuid NOT NULL,
	"words" text[] NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"updated_by" uuid NOT NULL,
	CONSTRAINT "studio_report_words_studioId_unique" UNIQUE("studio_id"),
	CONSTRAINT "studio_report_words_form" CHECK (cardinality("studio_report_words"."words") <= 100)
);
--> statement-breakpoint
ALTER TABLE "attachment_review" ADD CONSTRAINT "attachment_review_patient_id_patient_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patient"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attachment_review" ADD CONSTRAINT "attachment_review_chosen_by_app_user_id_fk" FOREIGN KEY ("chosen_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attachment_review" ADD CONSTRAINT "attachment_review_closed_by_app_user_id_fk" FOREIGN KEY ("closed_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "studio_report_words" ADD CONSTRAINT "studio_report_words_studio_id_studio_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studio"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "studio_report_words" ADD CONSTRAINT "studio_report_words_updated_by_app_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "attachment_review_attachment_id_index" ON "attachment_review" USING btree ("attachment_id");--> statement-breakpoint
CREATE INDEX "attachment_review_patient_id_index" ON "attachment_review" USING btree ("patient_id");--> statement-breakpoint
-- Aggiunto a mano (D472): la scelta sul documento è un dato del paziente. Storico, nessuna
-- cancellazione. Nasce sul documento della stessa cartella, non tolto; si chiude una volta sola, solo
-- da «da analizzare dal medico», e cambia paziente solo con il documento, dalla porta dello
-- spostamento (D397). Nient'altro cambia.
CREATE TRIGGER attachment_review_history AFTER INSERT OR UPDATE ON attachment_review FOR EACH ROW EXECUTE FUNCTION mmg_record_change();--> statement-breakpoint
CREATE TRIGGER attachment_review_no_delete BEFORE DELETE ON attachment_review FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano: la scelta sul documento resta');--> statement-breakpoint
CREATE TRIGGER attachment_review_no_truncate BEFORE TRUNCATE ON attachment_review FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano');--> statement-breakpoint
CREATE FUNCTION mmg_attachment_review_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (
      SELECT 1 FROM attachment
       WHERE id = NEW.attachment_id AND patient_id = NEW.patient_id AND removed_at IS NULL
    ) THEN
      RAISE EXCEPTION 'La scelta si fa su un documento della stessa cartella, non tolto' USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.patient_id IS DISTINCT FROM OLD.patient_id THEN
    IF NOT mmg_attachment_move_open(OLD.attachment_id, OLD.patient_id)
       OR (to_jsonb(NEW) - 'patient_id') IS DISTINCT FROM (to_jsonb(OLD) - 'patient_id') THEN
      RAISE EXCEPTION 'La scelta cambia cartella solo con il documento, quando lo si sposta' USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.closed_at IS NOT NULL OR NEW.closed_at IS NULL OR OLD.route <> 'for_doctor'
     OR (to_jsonb(NEW) - ARRAY['closed_at', 'closed_by', 'outcome'])
        IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['closed_at', 'closed_by', 'outcome']) THEN
    RAISE EXCEPTION 'Il segno «da analizzare» si toglie una volta sola, e la scelta non cambia' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER attachment_review_guard BEFORE INSERT OR UPDATE ON attachment_review FOR EACH ROW EXECUTE FUNCTION mmg_attachment_review_guard();--> statement-breakpoint
-- Le parole dello studio per le frasi del refertante (D473): cambiano, con la storia; non si cancellano.
CREATE TRIGGER studio_report_words_history AFTER INSERT OR UPDATE ON studio_report_words FOR EACH ROW EXECUTE FUNCTION mmg_record_change();--> statement-breakpoint
CREATE TRIGGER studio_report_words_no_delete BEFORE DELETE ON studio_report_words FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('Le parole dello studio non si cancellano: si cambiano');--> statement-breakpoint
CREATE TRIGGER studio_report_words_no_truncate BEFORE TRUNCATE ON studio_report_words FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('Le parole dello studio non si cancellano');
