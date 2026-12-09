CREATE TYPE "public"."death_certificate_status" AS ENUM('draft', 'delivered', 'discarded');--> statement-breakpoint
CREATE TABLE "death_certificate" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"patient_id" uuid NOT NULL,
	"archive_id" uuid NOT NULL,
	"doctor_user_id" uuid NOT NULL,
	"status" "death_certificate_status" DEFAULT 'draft' NOT NULL,
	"content" jsonb NOT NULL,
	"ascertained_at" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	"delivered_to" text,
	"delivery_recorded_at" timestamp with time zone,
	"delivery_recorded_by" uuid,
	"asl_notices" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"discard_reason" text,
	"discarded_at" timestamp with time zone,
	"discarded_by" uuid,
	"prepared_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "death_certificate" ADD CONSTRAINT "death_certificate_patient_id_patient_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patient"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "death_certificate" ADD CONSTRAINT "death_certificate_archive_id_archive_id_fk" FOREIGN KEY ("archive_id") REFERENCES "public"."archive"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "death_certificate" ADD CONSTRAINT "death_certificate_doctor_user_id_app_user_id_fk" FOREIGN KEY ("doctor_user_id") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "death_certificate" ADD CONSTRAINT "death_certificate_delivery_recorded_by_app_user_id_fk" FOREIGN KEY ("delivery_recorded_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "death_certificate" ADD CONSTRAINT "death_certificate_discarded_by_app_user_id_fk" FOREIGN KEY ("discarded_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "death_certificate" ADD CONSTRAINT "death_certificate_prepared_by_app_user_id_fk" FOREIGN KEY ("prepared_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "death_certificate_doctor_user_id_status_index" ON "death_certificate" USING btree ("doctor_user_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "death_certificate_one_per_patient" ON "death_certificate" USING btree ("patient_id") WHERE "death_certificate"."status" <> 'discarded';--> statement-breakpoint
CREATE INDEX "death_certificate_patient_id_index" ON "death_certificate" USING btree ("patient_id");--> statement-breakpoint
ALTER TABLE "death_certificate" ADD CONSTRAINT "death_certificate_delivered_check" CHECK ("status" <> 'delivered' OR ("delivered_at" IS NOT NULL AND "delivered_to" IS NOT NULL AND "delivery_recorded_by" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "death_certificate" ADD CONSTRAINT "death_certificate_discard_check" CHECK ("status" <> 'discarded' OR ("discard_reason" IS NOT NULL AND "discarded_at" IS NOT NULL AND "discarded_by" IS NOT NULL));--> statement-breakpoint
CREATE TRIGGER death_certificate_history AFTER INSERT OR UPDATE ON death_certificate FOR EACH ROW EXECUTE FUNCTION mmg_record_change();--> statement-breakpoint
CREATE TRIGGER death_certificate_no_delete BEFORE DELETE ON death_certificate FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano: una scheda mai consegnata si scarta con il motivo');--> statement-breakpoint
CREATE TRIGGER death_certificate_no_truncate BEFORE TRUNCATE ON death_certificate FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('I dati dei pazienti non si cancellano');
