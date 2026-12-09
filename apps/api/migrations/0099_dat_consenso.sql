CREATE TYPE "public"."advance_directive_act" AS ENUM('expressed', 'revoked');--> statement-breakpoint
CREATE TYPE "public"."advance_directive_form" AS ENUM('public_deed', 'authenticated_private_deed', 'civil_registry', 'health_facility', 'video', 'verbal_revocation');--> statement-breakpoint
CREATE TYPE "public"."informed_consent_mode" AS ENUM('written', 'video', 'device');--> statement-breakpoint
CREATE TYPE "public"."informed_consent_outcome" AS ENUM('accepted', 'refused', 'revoked');--> statement-breakpoint
ALTER TYPE "public"."clinical_entry_kind" ADD VALUE 'advance_directive';--> statement-breakpoint
ALTER TYPE "public"."clinical_entry_kind" ADD VALUE 'informed_consent';--> statement-breakpoint
CREATE TABLE "advance_directive_detail" (
	"entry_id" uuid PRIMARY KEY NOT NULL,
	"act" "advance_directive_act" NOT NULL,
	"form" "advance_directive_form" NOT NULL,
	"where_kept" text,
	"fiduciary_last_name" text,
	"fiduciary_first_name" text,
	"fiduciary_phone" text,
	"fiduciary_email" text,
	"fiduciary_accepted" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "informed_consent_detail" (
	"entry_id" uuid PRIMARY KEY NOT NULL,
	"treatment" text NOT NULL,
	"outcome" "informed_consent_outcome" NOT NULL,
	"mode" "informed_consent_mode" NOT NULL,
	"expressed_by" text,
	"information_waived" boolean DEFAULT false NOT NULL,
	"procedure_entry_id" uuid
);
--> statement-breakpoint
ALTER TABLE "patient_relative" ADD COLUMN "assists" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "patient_relative" ADD COLUMN "information_delegate" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "advance_directive_detail" ADD CONSTRAINT "advance_directive_detail_entry_id_clinical_entry_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."clinical_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "informed_consent_detail" ADD CONSTRAINT "informed_consent_detail_entry_id_clinical_entry_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."clinical_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "informed_consent_detail" ADD CONSTRAINT "informed_consent_detail_procedure_entry_id_clinical_entry_id_fk" FOREIGN KEY ("procedure_entry_id") REFERENCES "public"."clinical_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Aggiunto a mano, come in 0064 e 0098: storico e divieto di cancellazione per le voci nuove di D421 (DAT, consenso informato). Le voci si annullano con un motivo.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['advance_directive_detail', 'informed_consent_detail'] LOOP
    EXECUTE format(
      'CREATE TRIGGER %I AFTER INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION mmg_record_change()',
      t || '_history', t);
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE DELETE ON %I FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change(%L)',
      t || '_no_delete', t, 'I dati dei pazienti non si cancellano: si annullano con un motivo');
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change(%L)',
      t || '_no_truncate', t, 'I dati dei pazienti non si cancellano');
  END LOOP;
END $$;
