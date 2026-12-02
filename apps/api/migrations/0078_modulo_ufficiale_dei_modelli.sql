ALTER TABLE "template_certificate" ADD COLUMN "official_form" jsonb;--> statement-breakpoint
-- Il modulo ufficiale compilato (D321) non si modifica, come il testo del certificato. La protezione
-- ora copre anche le parti della struttura comune (D158), aggiunte dopo la 0015 senza protezione.
CREATE OR REPLACE FUNCTION mmg_template_certificate_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.annulled_at IS NOT NULL THEN
    RAISE EXCEPTION 'Il certificato annullato non si modifica';
  END IF;
  IF NEW.patient_id IS DISTINCT FROM OLD.patient_id OR
    NEW.template_key IS DISTINCT FROM OLD.template_key OR
    NEW.template_title IS DISTINCT FROM OLD.template_title OR
    NEW.template_version IS DISTINCT FROM OLD.template_version OR
    NEW.official IS DISTINCT FROM OLD.official OR
    NEW.source IS DISTINCT FROM OLD.source OR
    NEW.fields IS DISTINCT FROM OLD.fields OR
    NEW.paragraphs IS DISTINCT FROM OLD.paragraphs OR
    NEW.signature IS DISTINCT FROM OLD.signature OR
    NEW.parts IS DISTINCT FROM OLD.parts OR
    NEW.layout IS DISTINCT FROM OLD.layout OR
    NEW.official_form IS DISTINCT FROM OLD.official_form OR
    NEW.issued_on IS DISTINCT FROM OLD.issued_on OR
    NEW.valid_until IS DISTINCT FROM OLD.valid_until OR
    NEW.issued_by IS DISTINCT FROM OLD.issued_by OR
    NEW.issued_at IS DISTINCT FROM OLD.issued_at
  THEN
    RAISE EXCEPTION 'Il certificato rilasciato non si modifica: si annulla con un motivo';
  END IF;
  IF NEW.annulled_at IS NULL OR NEW.annulled_by IS NULL OR coalesce(trim(NEW.annul_reason), '') = '' THEN
    RAISE EXCEPTION 'Annullamento: servono data, autore e motivo';
  END IF;
  RETURN NEW;
END $$;
