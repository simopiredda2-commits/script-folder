CREATE TYPE "public"."act_state" AS ENUM('active', 'completed', 'aborted', 'suspended');--> statement-breakpoint
CREATE TYPE "public"."care_plan_activity" AS ENUM('medication', 'encounter', 'procedure');--> statement-breakpoint
CREATE TYPE "public"."organ_donation_choice" AS ENUM('consent', 'refusal');--> statement-breakpoint
ALTER TYPE "public"."clinical_entry_kind" ADD VALUE 'device';--> statement-breakpoint
ALTER TYPE "public"."clinical_entry_kind" ADD VALUE 'procedure';--> statement-breakpoint
ALTER TYPE "public"."clinical_entry_kind" ADD VALUE 'encounter';--> statement-breakpoint
ALTER TYPE "public"."clinical_entry_kind" ADD VALUE 'care_plan';--> statement-breakpoint
ALTER TYPE "public"."clinical_entry_kind" ADD VALUE 'organ_donation';--> statement-breakpoint
ALTER TYPE "public"."clinical_entry_kind" ADD VALUE 'disease_network';--> statement-breakpoint
CREATE TABLE "care_plan_detail" (
	"entry_id" uuid PRIMARY KEY NOT NULL,
	"activity" "care_plan_activity" NOT NULL,
	"code" text,
	"code_description" text,
	"atc_code" text,
	"description" text NOT NULL,
	"planned_from" date NOT NULL,
	"planned_to" date,
	"done_on" date
);
--> statement-breakpoint
CREATE TABLE "device_detail" (
	"entry_id" uuid PRIMARY KEY NOT NULL,
	"cnd_code" text NOT NULL,
	"cnd_description" text NOT NULL,
	"description" text,
	"supplied_on" date
);
--> statement-breakpoint
CREATE TABLE "disease_network_detail" (
	"entry_id" uuid PRIMARY KEY NOT NULL,
	"network_code" text,
	"network_code_system" text,
	"network_name" text NOT NULL,
	"joined_on" date,
	"state" "act_state" DEFAULT 'active' NOT NULL,
	"left_on" date
);
--> statement-breakpoint
CREATE TABLE "encounter_detail" (
	"entry_id" uuid PRIMARY KEY NOT NULL,
	"type_code" text NOT NULL,
	"type_description" text NOT NULL,
	"facility" text,
	"ended_on" date,
	"reason" text
);
--> statement-breakpoint
CREATE TABLE "organ_donation_detail" (
	"entry_id" uuid PRIMARY KEY NOT NULL,
	"choice" "organ_donation_choice" NOT NULL,
	"declared_where" text
);
--> statement-breakpoint
CREATE TABLE "procedure_detail" (
	"entry_id" uuid PRIMARY KEY NOT NULL,
	"code" text,
	"description" text NOT NULL,
	"state" "act_state" DEFAULT 'completed' NOT NULL,
	"ended_on" date,
	"reason_code" text,
	"reason_description" text,
	"encounter_entry_id" uuid,
	"facility" text
);
--> statement-breakpoint
ALTER TABLE "care_plan_detail" ADD CONSTRAINT "care_plan_detail_entry_id_clinical_entry_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."clinical_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_detail" ADD CONSTRAINT "device_detail_entry_id_clinical_entry_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."clinical_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "disease_network_detail" ADD CONSTRAINT "disease_network_detail_entry_id_clinical_entry_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."clinical_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "encounter_detail" ADD CONSTRAINT "encounter_detail_entry_id_clinical_entry_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."clinical_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organ_donation_detail" ADD CONSTRAINT "organ_donation_detail_entry_id_clinical_entry_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."clinical_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "procedure_detail" ADD CONSTRAINT "procedure_detail_entry_id_clinical_entry_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."clinical_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "procedure_detail" ADD CONSTRAINT "procedure_detail_encounter_entry_id_clinical_entry_id_fk" FOREIGN KEY ("encounter_entry_id") REFERENCES "public"."clinical_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Aggiunto a mano, come per la capacità motoria (0014): storico e divieto di cancellazione per le voci delle sezioni del Profilo che mancavano al caso 476 (D309). Le voci si annullano con un motivo.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['device_detail', 'encounter_detail', 'procedure_detail', 'care_plan_detail', 'organ_donation_detail', 'disease_network_detail'] LOOP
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
