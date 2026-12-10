CREATE TABLE "lab_limit" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"patient_id" uuid NOT NULL,
	"card_key" text NOT NULL,
	"card_version" text NOT NULL,
	"band_key" text NOT NULL,
	"operator" text NOT NULL,
	"low" numeric,
	"high" numeric,
	"unit" text NOT NULL,
	"label" text NOT NULL,
	"band_name" text NOT NULL,
	"source" text NOT NULL,
	"chosen_by" uuid NOT NULL,
	"chosen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_by" uuid,
	"ended_at" timestamp with time zone,
	CONSTRAINT "lab_limit_bounds" CHECK (("lab_limit"."operator" = 'tra' and "lab_limit"."low" is not null and "lab_limit"."high" is not null and "lab_limit"."low" < "lab_limit"."high")
        or ("lab_limit"."operator" in ('<', '≤') and "lab_limit"."low" is null and "lab_limit"."high" is not null)
        or ("lab_limit"."operator" in ('>', '≥') and "lab_limit"."low" is not null and "lab_limit"."high" is null)),
	CONSTRAINT "lab_limit_end" CHECK (("lab_limit"."ended_by" is null) = ("lab_limit"."ended_at" is null))
);
--> statement-breakpoint
ALTER TABLE "lab_limit" ADD CONSTRAINT "lab_limit_patient_id_patient_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patient"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lab_limit" ADD CONSTRAINT "lab_limit_chosen_by_app_user_id_fk" FOREIGN KEY ("chosen_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lab_limit" ADD CONSTRAINT "lab_limit_ended_by_app_user_id_fk" FOREIGN KEY ("ended_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "lab_limit_patient_id_index" ON "lab_limit" USING btree ("patient_id");--> statement-breakpoint
CREATE UNIQUE INDEX "lab_limit_active" ON "lab_limit" USING btree ("patient_id","card_key") WHERE "lab_limit"."ended_at" is null;--> statement-breakpoint
-- Aggiunto a mano, come in 0087 e 0100: storico, divieto di cancellazione e di modifica (D445). Il
-- limite scelto si toglie, una volta sola, con chi e quando; nient'altro cambia.
CREATE OR REPLACE FUNCTION mmg_lab_limit_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.ended_at IS NOT NULL THEN
    RAISE EXCEPTION 'Un limite tolto non cambia più';
  END IF;
  IF (NEW.id, NEW.patient_id, NEW.card_key, NEW.card_version, NEW.band_key, NEW.operator,
      NEW.low, NEW.high, NEW.unit, NEW.label, NEW.band_name, NEW.source, NEW.chosen_by,
      NEW.chosen_at)
     IS DISTINCT FROM
     (OLD.id, OLD.patient_id, OLD.card_key, OLD.card_version, OLD.band_key, OLD.operator,
      OLD.low, OLD.high, OLD.unit, OLD.label, OLD.band_name, OLD.source, OLD.chosen_by,
      OLD.chosen_at) THEN
    RAISE EXCEPTION 'Un limite scelto non si modifica: si toglie e se ne sceglie un altro';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER lab_limit_guard BEFORE UPDATE ON lab_limit FOR EACH ROW EXECUTE FUNCTION mmg_lab_limit_guard();--> statement-breakpoint
CREATE TRIGGER lab_limit_history AFTER INSERT OR UPDATE ON lab_limit FOR EACH ROW EXECUTE FUNCTION mmg_record_change();--> statement-breakpoint
CREATE TRIGGER lab_limit_no_delete BEFORE DELETE ON lab_limit FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano: un limite si toglie, con chi e quando');--> statement-breakpoint
CREATE TRIGGER lab_limit_no_truncate BEFORE TRUNCATE ON lab_limit FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano');
