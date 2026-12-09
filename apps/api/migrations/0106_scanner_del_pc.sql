CREATE TABLE "scanner_device" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"studio_id" uuid NOT NULL,
	"name" text NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"pairing_hash" text NOT NULL,
	"pairing_expires_at" timestamp with time zone NOT NULL,
	"paired_at" timestamp with time zone,
	"secret_hash" text,
	"computer" text,
	"system" text,
	"program_version" text,
	"revoked_at" timestamp with time zone,
	"revoked_by" uuid,
	CONSTRAINT "scanner_device_name" CHECK (length("scanner_device"."name") between 1 and 60)
);
--> statement-breakpoint
CREATE TABLE "scanner_presence" (
	"device_id" uuid PRIMARY KEY NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL,
	"scanners" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"listed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "scanner_scan" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"patient_id" uuid NOT NULL,
	"therapy_id" uuid,
	"item_kind" text,
	"item_key" text,
	"item_label" text,
	"requested_by" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"device_name" text NOT NULL,
	"scanner_id" text NOT NULL,
	"scanner_name" text NOT NULL,
	"side" text NOT NULL,
	"colors" text NOT NULL,
	"dpi" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"taken_at" timestamp with time zone,
	"received_at" timestamp with time zone,
	"pages" integer,
	"size_bytes" integer,
	"sha256" text,
	"failed_at" timestamp with time zone,
	"error_code" text,
	"error_message" text,
	"outcome" text,
	"closed_at" timestamp with time zone,
	"attachment_id" uuid,
	CONSTRAINT "scanner_scan_owner" CHECK (("scanner_scan"."therapy_id" is not null) <> ("scanner_scan"."item_kind" is not null and "scanner_scan"."item_key" is not null)),
	CONSTRAINT "scanner_scan_side" CHECK ("scanner_scan"."side" in ('vetro', 'alimentatore', 'fronte-retro')),
	CONSTRAINT "scanner_scan_colors" CHECK ("scanner_scan"."colors" in ('colori', 'grigi', 'bianco-e-nero')),
	CONSTRAINT "scanner_scan_dpi" CHECK ("scanner_scan"."dpi" in (150, 200, 300, 600)),
	CONSTRAINT "scanner_scan_outcome" CHECK ("scanner_scan"."outcome" is null or "scanner_scan"."outcome" in ('confermata', 'scartata'))
);
--> statement-breakpoint
CREATE TABLE "scanner_scan_content" (
	"scan_id" uuid PRIMARY KEY NOT NULL,
	"content" "bytea" NOT NULL
);
--> statement-breakpoint
ALTER TABLE "scanner_device" ADD CONSTRAINT "scanner_device_studio_id_studio_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studio"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scanner_device" ADD CONSTRAINT "scanner_device_created_by_app_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scanner_device" ADD CONSTRAINT "scanner_device_revoked_by_app_user_id_fk" FOREIGN KEY ("revoked_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scanner_presence" ADD CONSTRAINT "scanner_presence_device_id_scanner_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."scanner_device"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scanner_scan" ADD CONSTRAINT "scanner_scan_patient_id_patient_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patient"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scanner_scan" ADD CONSTRAINT "scanner_scan_therapy_id_therapy_id_fk" FOREIGN KEY ("therapy_id") REFERENCES "public"."therapy"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scanner_scan" ADD CONSTRAINT "scanner_scan_requested_by_app_user_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scanner_scan" ADD CONSTRAINT "scanner_scan_device_id_scanner_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."scanner_device"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scanner_scan" ADD CONSTRAINT "scanner_scan_attachment_id_attachment_id_fk" FOREIGN KEY ("attachment_id") REFERENCES "public"."attachment"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scanner_scan_content" ADD CONSTRAINT "scanner_scan_content_scan_id_scanner_scan_id_fk" FOREIGN KEY ("scan_id") REFERENCES "public"."scanner_scan"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "scanner_device_pairing_hash_index" ON "scanner_device" USING btree ("pairing_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "scanner_device_secret_hash_index" ON "scanner_device" USING btree ("secret_hash");--> statement-breakpoint
CREATE INDEX "scanner_device_studio_id_index" ON "scanner_device" USING btree ("studio_id");--> statement-breakpoint
CREATE INDEX "scanner_scan_patient_id_requested_by_index" ON "scanner_scan" USING btree ("patient_id","requested_by");--> statement-breakpoint
CREATE INDEX "scanner_scan_device_id_taken_at_index" ON "scanner_scan" USING btree ("device_id","taken_at");--> statement-breakpoint
-- D433: gli abbinamenti dei programmi per lo scanner. Si tiene la storia e non si cancellano: un
-- abbinamento si toglie.
CREATE TRIGGER scanner_device_history AFTER INSERT OR UPDATE ON scanner_device FOR EACH ROW EXECUTE FUNCTION mmg_record_change();--> statement-breakpoint
CREATE TRIGGER scanner_device_no_delete BEFORE DELETE ON scanner_device FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('Un abbinamento dello scanner non si cancella: si toglie');--> statement-breakpoint
CREATE TRIGGER scanner_device_no_truncate BEFORE TRUNCATE ON scanner_device FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('Gli abbinamenti degli scanner non si cancellano');--> statement-breakpoint
-- La richiesta di abbinamento non cambia. L'abbinamento si scrive una volta sola, entro la
-- scadenza del codice e prima che sia tolto, con l'impronta della credenziale. Tolto, non cambia
-- più.
CREATE OR REPLACE FUNCTION mmg_scanner_device_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.id, NEW.studio_id, NEW.name, NEW.created_by, NEW.created_at, NEW.pairing_hash,
      NEW.pairing_expires_at)
     IS DISTINCT FROM
     (OLD.id, OLD.studio_id, OLD.name, OLD.created_by, OLD.created_at, OLD.pairing_hash,
      OLD.pairing_expires_at) THEN
    RAISE EXCEPTION 'La richiesta di abbinamento non si modifica';
  END IF;
  IF OLD.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'L''abbinamento è stato tolto: non cambia più';
  END IF;
  IF OLD.paired_at IS NOT NULL
     AND (NEW.paired_at, NEW.secret_hash, NEW.computer, NEW.system, NEW.program_version)
         IS DISTINCT FROM
         (OLD.paired_at, OLD.secret_hash, OLD.computer, OLD.system, OLD.program_version) THEN
    RAISE EXCEPTION 'L''abbinamento fatto non cambia';
  END IF;
  IF NEW.paired_at IS NULL
     AND (NEW.secret_hash IS NOT NULL OR NEW.computer IS NOT NULL OR NEW.system IS NOT NULL
          OR NEW.program_version IS NOT NULL) THEN
    RAISE EXCEPTION 'La credenziale e i dati del PC vogliono l''abbinamento';
  END IF;
  IF OLD.paired_at IS NULL AND NEW.paired_at IS NOT NULL THEN
    IF NEW.paired_at > OLD.pairing_expires_at THEN
      RAISE EXCEPTION 'Il codice di abbinamento è scaduto';
    END IF;
    IF NEW.secret_hash IS NULL THEN
      RAISE EXCEPTION 'L''abbinamento vuole l''impronta della credenziale';
    END IF;
  END IF;
  IF NEW.revoked_at IS NULL AND NEW.revoked_by IS NOT NULL THEN
    RAISE EXCEPTION 'Chi toglie l''abbinamento vuole il momento';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER scanner_device_guard BEFORE UPDATE ON scanner_device FOR EACH ROW EXECUTE FUNCTION mmg_scanner_device_guard();--> statement-breakpoint
-- Le richieste di scansione allo scanner di un PC: si tiene la storia e non si cancellano, come
-- gli altri dati dei pazienti.
CREATE TRIGGER scanner_scan_history AFTER INSERT OR UPDATE ON scanner_scan FOR EACH ROW EXECUTE FUNCTION mmg_record_change();--> statement-breakpoint
CREATE TRIGGER scanner_scan_no_delete BEFORE DELETE ON scanner_scan FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano: una scansione si scarta');--> statement-breakpoint
CREATE TRIGGER scanner_scan_no_truncate BEFORE TRUNCATE ON scanner_scan FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano');--> statement-breakpoint
-- La richiesta non cambia. Il programma la prende una volta sola, prima che scada; poi, una volta
-- sola, manda il documento (entro 10 minuti dalla presa: SCANNER_SCAN_MINUTES) oppure dice perché
-- la scansione non è riuscita, mai tutte e due. La fine si scrive una volta sola: confermata, dopo
-- l'arrivo e con l'allegato; oppure scartata. Poi la riga non cambia più.
CREATE OR REPLACE FUNCTION mmg_scanner_scan_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.id, NEW.patient_id, NEW.therapy_id, NEW.item_kind, NEW.item_key, NEW.item_label,
      NEW.requested_by, NEW.device_id, NEW.device_name, NEW.scanner_id, NEW.scanner_name,
      NEW.side, NEW.colors, NEW.dpi, NEW.created_at, NEW.expires_at)
     IS DISTINCT FROM
     (OLD.id, OLD.patient_id, OLD.therapy_id, OLD.item_kind, OLD.item_key, OLD.item_label,
      OLD.requested_by, OLD.device_id, OLD.device_name, OLD.scanner_id, OLD.scanner_name,
      OLD.side, OLD.colors, OLD.dpi, OLD.created_at, OLD.expires_at) THEN
    RAISE EXCEPTION 'La richiesta di scansione non si modifica';
  END IF;
  IF OLD.outcome IS NOT NULL THEN
    RAISE EXCEPTION 'La scansione è già stata confermata o scartata: non cambia più';
  END IF;
  IF OLD.taken_at IS NOT NULL AND NEW.taken_at IS DISTINCT FROM OLD.taken_at THEN
    RAISE EXCEPTION 'La richiesta è già stata presa dal programma';
  END IF;
  IF OLD.taken_at IS NULL AND NEW.taken_at IS NOT NULL AND NEW.taken_at > OLD.expires_at THEN
    RAISE EXCEPTION 'La richiesta di scansione è scaduta';
  END IF;
  IF OLD.received_at IS NOT NULL
     AND (NEW.received_at, NEW.pages, NEW.size_bytes, NEW.sha256)
         IS DISTINCT FROM (OLD.received_at, OLD.pages, OLD.size_bytes, OLD.sha256) THEN
    RAISE EXCEPTION 'Il documento arrivato dallo scanner non cambia';
  END IF;
  IF OLD.failed_at IS NOT NULL
     AND (NEW.failed_at, NEW.error_code, NEW.error_message)
         IS DISTINCT FROM (OLD.failed_at, OLD.error_code, OLD.error_message) THEN
    RAISE EXCEPTION 'L''errore della scansione non cambia';
  END IF;
  IF NEW.received_at IS NOT NULL AND NEW.failed_at IS NOT NULL THEN
    RAISE EXCEPTION 'Una scansione arriva o non riesce, non tutte e due';
  END IF;
  IF OLD.received_at IS NULL AND NEW.received_at IS NOT NULL THEN
    IF NEW.taken_at IS NULL THEN
      RAISE EXCEPTION 'Il documento arriva solo dopo che il programma ha preso la richiesta';
    END IF;
    IF NEW.received_at > NEW.taken_at + interval '10 minutes' THEN
      RAISE EXCEPTION 'Il tempo per mandare il documento è finito';
    END IF;
    IF NEW.pages IS NULL OR NEW.size_bytes IS NULL OR NEW.sha256 IS NULL THEN
      RAISE EXCEPTION 'Il documento arrivato vuole pagine, dimensione e impronta';
    END IF;
  END IF;
  IF NEW.received_at IS NULL
     AND (NEW.pages IS NOT NULL OR NEW.size_bytes IS NOT NULL OR NEW.sha256 IS NOT NULL) THEN
    RAISE EXCEPTION 'Pagine, dimensione e impronta vogliono il documento arrivato';
  END IF;
  IF OLD.failed_at IS NULL AND NEW.failed_at IS NOT NULL THEN
    IF NEW.taken_at IS NULL THEN
      RAISE EXCEPTION 'Una scansione non riesce solo dopo che il programma ha preso la richiesta';
    END IF;
    IF NEW.error_code IS NULL OR NEW.error_message IS NULL THEN
      RAISE EXCEPTION 'La scansione non riuscita vuole il codice e il messaggio';
    END IF;
  END IF;
  IF NEW.failed_at IS NULL AND (NEW.error_code IS NOT NULL OR NEW.error_message IS NOT NULL) THEN
    RAISE EXCEPTION 'Il codice e il messaggio vogliono la scansione non riuscita';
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
CREATE TRIGGER scanner_scan_guard BEFORE UPDATE ON scanner_scan FOR EACH ROW EXECUTE FUNCTION mmg_scanner_scan_guard();--> statement-breakpoint
-- Il file si aggiunge solo a una scansione arrivata e in attesa, con la stessa impronta, e non
-- cambia; si toglie solo quando la scansione è scartata, o confermata con l'allegato che ha la
-- stessa impronta e il suo contenuto.
CREATE OR REPLACE FUNCTION mmg_scanner_scan_content_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (
      SELECT 1 FROM scanner_scan s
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
    SELECT 1 FROM scanner_scan s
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
CREATE TRIGGER scanner_scan_content_guard BEFORE INSERT OR UPDATE OR DELETE ON scanner_scan_content FOR EACH ROW EXECUTE FUNCTION mmg_scanner_scan_content_guard();--> statement-breakpoint
CREATE TRIGGER scanner_scan_content_no_truncate BEFORE TRUNCATE ON scanner_scan_content FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano');
