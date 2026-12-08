CREATE TABLE "phone_scan" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"patient_id" uuid NOT NULL,
	"therapy_id" uuid,
	"item_kind" text,
	"item_key" text,
	"item_label" text,
	"requested_by" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone,
	"pages" integer,
	"size_bytes" integer,
	"sha256" text,
	"outcome" text,
	"closed_at" timestamp with time zone,
	"attachment_id" uuid,
	CONSTRAINT "phone_scan_owner" CHECK (("phone_scan"."therapy_id" is not null) <> ("phone_scan"."item_kind" is not null and "phone_scan"."item_key" is not null)),
	CONSTRAINT "phone_scan_outcome" CHECK ("phone_scan"."outcome" is null or "phone_scan"."outcome" in ('confermata', 'scartata'))
);
--> statement-breakpoint
CREATE TABLE "phone_scan_content" (
	"scan_id" uuid PRIMARY KEY NOT NULL,
	"content" "bytea" NOT NULL
);
--> statement-breakpoint
ALTER TABLE "phone_scan" ADD CONSTRAINT "phone_scan_patient_id_patient_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patient"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "phone_scan" ADD CONSTRAINT "phone_scan_therapy_id_therapy_id_fk" FOREIGN KEY ("therapy_id") REFERENCES "public"."therapy"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "phone_scan" ADD CONSTRAINT "phone_scan_requested_by_app_user_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "phone_scan" ADD CONSTRAINT "phone_scan_attachment_id_attachment_id_fk" FOREIGN KEY ("attachment_id") REFERENCES "public"."attachment"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "phone_scan_content" ADD CONSTRAINT "phone_scan_content_scan_id_phone_scan_id_fk" FOREIGN KEY ("scan_id") REFERENCES "public"."phone_scan"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "phone_scan_token_hash_index" ON "phone_scan" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "phone_scan_patient_id_requested_by_index" ON "phone_scan" USING btree ("patient_id","requested_by");--> statement-breakpoint
-- D418: le richieste di scansione dal telefono. Si tiene la storia delle modifiche e non si
-- cancellano, come gli altri dati dei pazienti.
CREATE TRIGGER phone_scan_history AFTER INSERT OR UPDATE ON phone_scan FOR EACH ROW EXECUTE FUNCTION mmg_record_change();--> statement-breakpoint
CREATE TRIGGER phone_scan_no_delete BEFORE DELETE ON phone_scan FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano: una scansione si scarta');--> statement-breakpoint
CREATE TRIGGER phone_scan_no_truncate BEFORE TRUNCATE ON phone_scan FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano');--> statement-breakpoint
-- La richiesta non cambia. L'arrivo si scrive una volta sola, entro la scadenza del codice, con
-- pagine, dimensione e impronta. La fine si scrive una volta sola: confermata, dopo l'arrivo e con
-- l'allegato; oppure scartata. Poi la riga non cambia più.
CREATE OR REPLACE FUNCTION mmg_phone_scan_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.id, NEW.patient_id, NEW.therapy_id, NEW.item_kind, NEW.item_key, NEW.item_label,
      NEW.requested_by, NEW.token_hash, NEW.created_at, NEW.expires_at)
     IS DISTINCT FROM
     (OLD.id, OLD.patient_id, OLD.therapy_id, OLD.item_kind, OLD.item_key, OLD.item_label,
      OLD.requested_by, OLD.token_hash, OLD.created_at, OLD.expires_at) THEN
    RAISE EXCEPTION 'La richiesta di scansione non si modifica';
  END IF;
  IF OLD.outcome IS NOT NULL THEN
    RAISE EXCEPTION 'La scansione è già stata confermata o scartata: non cambia più';
  END IF;
  IF OLD.received_at IS NOT NULL
     AND (NEW.received_at, NEW.pages, NEW.size_bytes, NEW.sha256)
         IS DISTINCT FROM (OLD.received_at, OLD.pages, OLD.size_bytes, OLD.sha256) THEN
    RAISE EXCEPTION 'Il documento arrivato dal telefono non cambia';
  END IF;
  IF OLD.received_at IS NULL AND NEW.received_at IS NOT NULL THEN
    IF NEW.received_at > OLD.expires_at THEN
      RAISE EXCEPTION 'Il codice della scansione è scaduto';
    END IF;
    IF NEW.pages IS NULL OR NEW.size_bytes IS NULL OR NEW.sha256 IS NULL THEN
      RAISE EXCEPTION 'Il documento arrivato vuole pagine, dimensione e impronta';
    END IF;
  END IF;
  IF NEW.outcome IS NULL AND (NEW.closed_at IS NOT NULL OR NEW.attachment_id IS NOT NULL) THEN
    RAISE EXCEPTION 'La fine della scansione vuole l''esito';
  END IF;
  IF NEW.outcome IS NOT NULL AND NEW.closed_at IS NULL THEN
    RAISE EXCEPTION 'La fine della scansione vuole il momento';
  END IF;
  IF NEW.outcome = 'confermata' AND (NEW.received_at IS NULL OR NEW.attachment_id IS NULL) THEN
    RAISE EXCEPTION 'Si conferma solo un documento arrivato, con il suo allegato';
  END IF;
  IF NEW.outcome = 'scartata' AND NEW.attachment_id IS NOT NULL THEN
    RAISE EXCEPTION 'Una scansione scartata non ha l''allegato';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER phone_scan_guard BEFORE UPDATE ON phone_scan FOR EACH ROW EXECUTE FUNCTION mmg_phone_scan_guard();--> statement-breakpoint
-- Il file si aggiunge solo a una scansione arrivata e in attesa, con la stessa impronta, e non
-- cambia; si toglie solo quando la scansione è scartata, o confermata con l'allegato che ha la
-- stessa impronta e il suo contenuto.
CREATE OR REPLACE FUNCTION mmg_phone_scan_content_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (
      SELECT 1 FROM phone_scan s
       WHERE s.id = NEW.scan_id AND s.outcome IS NULL AND s.received_at IS NOT NULL
         AND s.sha256 = encode(sha256(NEW.content), 'hex')
    ) THEN
      RAISE EXCEPTION 'Il file si aggiunge solo a una scansione arrivata e in attesa, con la sua impronta';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Il file di una scansione non si modifica';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM phone_scan s
     WHERE s.id = OLD.scan_id
       AND (s.outcome = 'scartata'
            OR (s.outcome = 'confermata' AND EXISTS (
              SELECT 1 FROM attachment a
                JOIN attachment_content c ON c.attachment_id = a.id
               WHERE a.id = s.attachment_id AND a.sha256 = s.sha256)))
  ) THEN
    RAISE EXCEPTION 'Il file di una scansione si toglie solo quando è scartata o è passato all''allegato';
  END IF;
  RETURN OLD;
END $$;--> statement-breakpoint
CREATE TRIGGER phone_scan_content_guard BEFORE INSERT OR UPDATE OR DELETE ON phone_scan_content FOR EACH ROW EXECUTE FUNCTION mmg_phone_scan_content_guard();--> statement-breakpoint
CREATE TRIGGER phone_scan_content_no_truncate BEFORE TRUNCATE ON phone_scan_content FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano');
