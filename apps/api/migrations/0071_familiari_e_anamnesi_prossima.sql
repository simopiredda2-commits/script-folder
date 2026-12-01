CREATE TYPE "public"."relative_role" AS ENUM('mother', 'father', 'parent', 'guardian', 'support_administrator', 'curator', 'relative');--> statement-breakpoint
ALTER TYPE "public"."anamnesis_section" ADD VALUE 'recent_pathological' BEFORE 'pregnancies';--> statement-breakpoint
CREATE TABLE "patient_relative" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"patient_id" uuid NOT NULL,
	"role" "relative_role" NOT NULL,
	"relationship" text,
	"last_name" text NOT NULL,
	"first_name" text NOT NULL,
	"fiscal_code" text,
	"phone" text,
	"email" text,
	"health_representation" boolean DEFAULT false NOT NULL,
	"court_order" text,
	"valid_from" date,
	"valid_to" date,
	"notes" text,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"removed_at" timestamp with time zone,
	"removed_by" uuid
);
--> statement-breakpoint
ALTER TABLE "patient_relative" ADD CONSTRAINT "patient_relative_patient_id_patient_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patient"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "patient_relative" ADD CONSTRAINT "patient_relative_created_by_app_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "patient_relative" ADD CONSTRAINT "patient_relative_removed_by_app_user_id_fk" FOREIGN KEY ("removed_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "patient_relative_patient_id_index" ON "patient_relative" USING btree ("patient_id");--> statement-breakpoint
-- Aggiunto a mano (D316): i familiari del paziente hanno lo storico di ogni modifica e non si cancellano; «Togli» scrive chi e quando.
CREATE TRIGGER patient_relative_history AFTER INSERT OR UPDATE ON patient_relative FOR EACH ROW EXECUTE FUNCTION mmg_record_change();--> statement-breakpoint
CREATE TRIGGER patient_relative_no_delete BEFORE DELETE ON patient_relative FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano: un familiare si toglie con «Togli»');--> statement-breakpoint
CREATE TRIGGER patient_relative_no_truncate BEFORE TRUNCATE ON patient_relative FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano');
