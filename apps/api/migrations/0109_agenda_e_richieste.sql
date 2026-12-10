ALTER TABLE "appointment" ADD COLUMN "cancel_reason" text;--> statement-breakpoint
ALTER TABLE "appointment" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "appointment" ADD COLUMN "updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "appointment" ADD COLUMN "updated_by" uuid;--> statement-breakpoint
ALTER TABLE "patient_request" ADD COLUMN "created_by" uuid;--> statement-breakpoint
ALTER TABLE "patient_request" ADD COLUMN "handled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "patient_request" ADD COLUMN "appointment_id" uuid;--> statement-breakpoint
ALTER TABLE "appointment" ADD CONSTRAINT "appointment_updated_by_app_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "patient_request" ADD CONSTRAINT "patient_request_created_by_app_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "patient_request" ADD CONSTRAINT "patient_request_appointment_id_appointment_id_fk" FOREIGN KEY ("appointment_id") REFERENCES "public"."appointment"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "appointment_doctor_user_id_starts_at_index" ON "appointment" USING btree ("doctor_user_id","starts_at");--> statement-breakpoint
CREATE INDEX "patient_request_patient_id_index" ON "patient_request" USING btree ("patient_id");--> statement-breakpoint
ALTER TABLE "appointment" ADD CONSTRAINT "appointment_ends_after_start" CHECK ("appointment"."ends_at" > "appointment"."starts_at");--> statement-breakpoint
ALTER TABLE "appointment" ADD CONSTRAINT "appointment_cancel_reason" CHECK ("appointment"."cancel_reason" is null or "appointment"."status" = 'cancelled');--> statement-breakpoint
ALTER TABLE "patient_request" ADD CONSTRAINT "patient_request_outcome" CHECK ("patient_request"."status" <> 'rejected' or coalesce(btrim("patient_request"."outcome"), '') <> '');