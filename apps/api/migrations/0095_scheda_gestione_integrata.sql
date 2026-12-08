CREATE TYPE "public"."integrated_care_outcome" AS ENUM('sending', 'accepted', 'rejected', 'unreachable', 'no_answer');--> statement-breakpoint
CREATE TABLE "integrated_care_sending" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"archive_id" uuid NOT NULL,
	"area" text NOT NULL,
	"period_from" date NOT NULL,
	"period_to" date NOT NULL,
	"outcome" "integrated_care_outcome" NOT NULL,
	"protocol" text,
	"message" text,
	"environment" text NOT NULL,
	"patients" integer NOT NULL,
	"content" jsonb NOT NULL,
	"sent_by" uuid NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "integrated_care_value" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"patient_id" uuid NOT NULL,
	"area" text NOT NULL,
	"field" text NOT NULL,
	"value" text NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "integrated_care_sending" ADD CONSTRAINT "integrated_care_sending_archive_id_archive_id_fk" FOREIGN KEY ("archive_id") REFERENCES "public"."archive"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integrated_care_sending" ADD CONSTRAINT "integrated_care_sending_sent_by_app_user_id_fk" FOREIGN KEY ("sent_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integrated_care_value" ADD CONSTRAINT "integrated_care_value_patient_id_patient_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patient"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integrated_care_value" ADD CONSTRAINT "integrated_care_value_updated_by_app_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "integrated_care_sending_archive_id_area_period_from_index" ON "integrated_care_sending" USING btree ("archive_id","area","period_from");--> statement-breakpoint
CREATE UNIQUE INDEX "integrated_care_sending_one" ON "integrated_care_sending" USING btree ("archive_id","area","period_from") WHERE "integrated_care_sending"."outcome" = 'sending';--> statement-breakpoint
CREATE UNIQUE INDEX "integrated_care_value_patient_id_area_field_index" ON "integrated_care_value" USING btree ("patient_id","area","field");--> statement-breakpoint
-- Aggiunto a mano (D410): degli invii della scheda si scrive solo l'esito, una volta, quando il
-- portale risponde o l'invio resta senza risposta; non si cancellano. Il motivo arriva dal trigger.
CREATE FUNCTION mmg_integrated_care_sending_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.outcome <> 'sending' OR NEW.outcome = 'sending'
    OR (NEW.id, NEW.archive_id, NEW.area, NEW.period_from, NEW.period_to, NEW.environment,
        NEW.patients, NEW.content, NEW.sent_by, NEW.started_at)
      IS DISTINCT FROM (OLD.id, OLD.archive_id, OLD.area, OLD.period_from, OLD.period_to,
        OLD.environment, OLD.patients, OLD.content, OLD.sent_by, OLD.started_at) THEN
    PERFORM mmg_forbid(TG_ARGV[0]);
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER integrated_care_sending_guard BEFORE UPDATE ON integrated_care_sending
  FOR EACH ROW EXECUTE FUNCTION mmg_integrated_care_sending_guard('Degli invii della scheda della gestione integrata si scrive solo l''esito, una volta');
--> statement-breakpoint
CREATE TRIGGER integrated_care_sending_no_delete BEFORE DELETE ON integrated_care_sending
  FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('Gli invii della scheda della gestione integrata non si cancellano');
--> statement-breakpoint
CREATE TRIGGER integrated_care_sending_no_truncate BEFORE TRUNCATE ON integrated_care_sending
  FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('Gli invii della scheda della gestione integrata non si cancellano');
--> statement-breakpoint
-- I campi scritti a mano sono dati dei pazienti: storico di ogni modifica, nessuna cancellazione.
CREATE TRIGGER integrated_care_value_history AFTER INSERT OR UPDATE ON integrated_care_value
  FOR EACH ROW EXECUTE FUNCTION mmg_record_change();
--> statement-breakpoint
CREATE TRIGGER integrated_care_value_no_delete BEFORE DELETE ON integrated_care_value
  FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano');
--> statement-breakpoint
CREATE TRIGGER integrated_care_value_no_truncate BEFORE TRUNCATE ON integrated_care_value
  FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano');
