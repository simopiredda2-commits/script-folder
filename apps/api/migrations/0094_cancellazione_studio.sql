ALTER TABLE "access_log" ADD COLUMN "erased_by" bigint;--> statement-breakpoint

-- Cancellazione dei dati di uno studio alla fine del contratto (D408). Il registro degli accessi è
-- una catena comune a tutti gli studi: le righe dello studio restano al loro posto senza i dati
-- (numero, ora e impronte), con erased_by, il numero dell'evento «cancellazione_studio» che le
-- dichiara. L'evento, una riga normale della catena, porta quante sono e l'impronta del loro elenco.

-- 1. Impronta dell'elenco delle righe cancellate da un evento (numero e impronta di ogni riga):
--    la stessa funzione serve al comando e alla verifica.
CREATE FUNCTION mmg_access_log_erased_digest(event_seq bigint) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT encode(sha256(convert_to(
    coalesce(string_agg(seq::text || ':' || hash, ',' ORDER BY seq), ''), 'UTF8')), 'hex')
  FROM access_log WHERE erased_by = event_seq
$$;
--> statement-breakpoint

-- 2. Verifica della catena: come prima per le righe intere; di una riga cancellata si controllano
--    il numero e l'impronta della precedente, che sia davvero senza dati e che l'evento che la
--    dichiara venga dopo. Poi ogni evento deve tornare con le righe che dichiara: una riga
--    cancellata in più, in meno o cambiata rompe la catena all'evento.
CREATE OR REPLACE FUNCTION mmg_access_log_verify() RETURNS bigint
LANGUAGE plpgsql STABLE AS $$
DECLARE
  r access_log;
  expected_seq bigint := 1;
  prev text := '';
  broken bigint;
  declared bigint;
  e record;
BEGIN
  FOR r IN SELECT * FROM access_log ORDER BY seq LOOP
    IF r.seq <> expected_seq OR r.prev_hash <> prev THEN
      RETURN expected_seq;
    END IF;
    IF r.erased_by IS NULL THEN
      IF r.hash <> mmg_access_log_hash(prev, r) THEN
        RETURN expected_seq;
      END IF;
    ELSIF r.erased_by <= r.seq OR r.studio_id IS NOT NULL OR r.user_id IS NOT NULL
      OR r.patient_id IS NOT NULL OR r.workstation IS NOT NULL OR r.action <> ''
      OR r.outcome <> '' OR r.details <> '{}'::jsonb THEN
      RETURN expected_seq;
    END IF;
    prev := r.hash;
    expected_seq := expected_seq + 1;
  END LOOP;
  SELECT min(x.seq) INTO broken FROM access_log x
  WHERE x.erased_by IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM access_log ev
    WHERE ev.seq = x.erased_by AND ev.erased_by IS NULL
      AND ev.action = 'cancellazione_studio' AND ev.outcome = 'riuscito');
  IF broken IS NOT NULL THEN
    RETURN broken;
  END IF;
  FOR e IN
    SELECT seq, details FROM access_log
    WHERE erased_by IS NULL AND action = 'cancellazione_studio' AND outcome = 'riuscito'
    ORDER BY seq
  LOOP
    declared := CASE WHEN e.details ->> 'righe_cancellate' ~ '^[0-9]+$'
      THEN (e.details ->> 'righe_cancellate')::bigint ELSE -1 END;
    IF (SELECT count(*) FROM access_log WHERE erased_by = e.seq) <> declared
       OR mmg_access_log_erased_digest(e.seq) IS DISTINCT FROM e.details ->> 'impronta' THEN
      RETURN e.seq;
    END IF;
  END LOOP;
  RETURN NULL;
END $$;
