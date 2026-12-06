CREATE TYPE "public"."lab_reading_status" AS ENUM('pending', 'confirmed', 'discarded');--> statement-breakpoint
CREATE TABLE "lab_reading" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"patient_id" uuid NOT NULL,
	"status" "lab_reading_status" DEFAULT 'pending' NOT NULL,
	"report_date" date NOT NULL,
	"laboratory" text,
	"fiscal_code" text,
	"method" text NOT NULL,
	"results" jsonb NOT NULL,
	"note" text,
	"file_name" text NOT NULL,
	"media_type" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"sha256" text NOT NULL,
	"prepared_by" uuid NOT NULL,
	"prepared_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"discard_reason" text,
	"report_entry_id" uuid,
	CONSTRAINT "lab_reading_decision" CHECK (("lab_reading"."status" = 'pending' and "lab_reading"."decided_by" is null and "lab_reading"."decided_at" is null
            and "lab_reading"."discard_reason" is null and "lab_reading"."report_entry_id" is null)
        or ("lab_reading"."status" = 'confirmed' and "lab_reading"."decided_by" is not null and "lab_reading"."decided_at" is not null
            and "lab_reading"."discard_reason" is null and "lab_reading"."report_entry_id" is not null)
        or ("lab_reading"."status" = 'discarded' and "lab_reading"."decided_by" is not null and "lab_reading"."decided_at" is not null
            and "lab_reading"."discard_reason" is not null and "lab_reading"."report_entry_id" is null))
);
--> statement-breakpoint
CREATE TABLE "lab_reading_content" (
	"reading_id" uuid PRIMARY KEY NOT NULL,
	"content" "bytea" NOT NULL
);
--> statement-breakpoint
ALTER TABLE "lab_reading" ADD CONSTRAINT "lab_reading_patient_id_patient_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patient"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lab_reading" ADD CONSTRAINT "lab_reading_prepared_by_app_user_id_fk" FOREIGN KEY ("prepared_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lab_reading" ADD CONSTRAINT "lab_reading_decided_by_app_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lab_reading" ADD CONSTRAINT "lab_reading_report_entry_id_clinical_entry_id_fk" FOREIGN KEY ("report_entry_id") REFERENCES "public"."clinical_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lab_reading_content" ADD CONSTRAINT "lab_reading_content_reading_id_lab_reading_id_fk" FOREIGN KEY ("reading_id") REFERENCES "public"."lab_reading"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "lab_reading_patient_id_status_index" ON "lab_reading" USING btree ("patient_id","status");--> statement-breakpoint
CREATE INDEX "lab_reading_status_index" ON "lab_reading" USING btree ("status");--> statement-breakpoint
-- D371: le letture dei referti preparate per il medico. Si tiene la storia delle modifiche e non si
-- cancellano, come gli altri dati dei pazienti.
CREATE TRIGGER lab_reading_history AFTER INSERT OR UPDATE ON lab_reading FOR EACH ROW EXECUTE FUNCTION mmg_record_change();--> statement-breakpoint
CREATE TRIGGER lab_reading_no_delete BEFORE DELETE ON lab_reading FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano: una lettura sbagliata si scarta con il motivo');--> statement-breakpoint
CREATE TRIGGER lab_reading_no_truncate BEFORE TRUNCATE ON lab_reading FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano');--> statement-breakpoint
-- Una lettura in attesa si conferma o si scarta una volta sola; quello che è stato preparato resta
-- com'era: il medico corregge i valori negli esami che scrive confermando.
CREATE OR REPLACE FUNCTION mmg_lab_reading_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'pending' THEN
    RAISE EXCEPTION 'La lettura del referto è già stata confermata o scartata: non cambia più';
  END IF;
  IF (NEW.id, NEW.patient_id, NEW.report_date, NEW.laboratory, NEW.fiscal_code, NEW.method,
      NEW.results, NEW.note, NEW.file_name, NEW.media_type, NEW.size_bytes, NEW.sha256,
      NEW.prepared_by, NEW.prepared_at)
     IS DISTINCT FROM
     (OLD.id, OLD.patient_id, OLD.report_date, OLD.laboratory, OLD.fiscal_code, OLD.method,
      OLD.results, OLD.note, OLD.file_name, OLD.media_type, OLD.size_bytes, OLD.sha256,
      OLD.prepared_by, OLD.prepared_at) THEN
    RAISE EXCEPTION 'La lettura preparata non si modifica: il medico corregge i valori quando la conferma';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER lab_reading_guard BEFORE UPDATE ON lab_reading FOR EACH ROW EXECUTE FUNCTION mmg_lab_reading_guard();--> statement-breakpoint
-- Il file si aggiunge solo a una lettura in attesa e non cambia; si toglie solo quando è passato,
-- con la stessa impronta, all'allegato della voce «referto» scritta alla conferma.
CREATE OR REPLACE FUNCTION mmg_lab_reading_content_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM lab_reading r WHERE r.id = NEW.reading_id AND r.status = 'pending') THEN
      RAISE EXCEPTION 'Il file si aggiunge solo a una lettura in attesa del medico';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Il file di una lettura non si modifica';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM lab_reading r
      JOIN attachment a ON a.entry_id = r.report_entry_id AND a.sha256 = r.sha256
      JOIN attachment_content c ON c.attachment_id = a.id
     WHERE r.id = OLD.reading_id AND r.status = 'confirmed'
  ) THEN
    RAISE EXCEPTION 'Il file di una lettura si toglie solo quando è passato al referto confermato';
  END IF;
  RETURN OLD;
END $$;--> statement-breakpoint
CREATE TRIGGER lab_reading_content_guard BEFORE INSERT OR UPDATE OR DELETE ON lab_reading_content FOR EACH ROW EXECUTE FUNCTION mmg_lab_reading_content_guard();--> statement-breakpoint
CREATE TRIGGER lab_reading_content_no_truncate BEFORE TRUNCATE ON lab_reading_content FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano');
