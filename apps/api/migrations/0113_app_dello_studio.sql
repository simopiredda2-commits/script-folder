CREATE TYPE "public"."record_source" AS ENUM('studio', 'app');--> statement-breakpoint
ALTER TYPE "public"."patient_request_kind" ADD VALUE 'referral';--> statement-breakpoint
CREATE TABLE "ready_link" (
	"studio_id" uuid PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"base_url" text,
	"key_enc" "bytea",
	"updated_at" timestamp with time zone,
	"updated_by" uuid,
	"list_sent_at" timestamp with time zone,
	"list_rows" integer,
	"list_rejected" integer,
	"list_error" text,
	"list_hash" text,
	"requests_checked_at" timestamp with time zone,
	"requests_cursor" text,
	"requests_error" text,
	"requests_unmatched" integer
);
--> statement-breakpoint
CREATE TABLE "ready_list_archive" (
	"archive_id" uuid PRIMARY KEY NOT NULL,
	"studio_id" uuid NOT NULL,
	"enabled_at" timestamp with time zone NOT NULL,
	"enabled_by" uuid NOT NULL
);
--> statement-breakpoint
ALTER TABLE "appointment" ALTER COLUMN "created_by" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "appointment" ADD COLUMN "source" "record_source" DEFAULT 'studio' NOT NULL;--> statement-breakpoint
ALTER TABLE "appointment" ADD COLUMN "external_id" text;--> statement-breakpoint
ALTER TABLE "patient_request" ADD COLUMN "source" "record_source" DEFAULT 'studio' NOT NULL;--> statement-breakpoint
ALTER TABLE "patient_request" ADD COLUMN "external_id" text;--> statement-breakpoint
ALTER TABLE "patient_request" ADD COLUMN "app_attachments" jsonb;--> statement-breakpoint
ALTER TABLE "patient_request" ADD COLUMN "reply_sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "patient_request" ADD COLUMN "reply_error" text;--> statement-breakpoint
ALTER TABLE "ready_link" ADD CONSTRAINT "ready_link_studio_id_studio_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studio"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ready_link" ADD CONSTRAINT "ready_link_updated_by_app_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ready_list_archive" ADD CONSTRAINT "ready_list_archive_archive_id_archive_id_fk" FOREIGN KEY ("archive_id") REFERENCES "public"."archive"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ready_list_archive" ADD CONSTRAINT "ready_list_archive_studio_id_studio_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studio"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ready_list_archive" ADD CONSTRAINT "ready_list_archive_enabled_by_app_user_id_fk" FOREIGN KEY ("enabled_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ready_list_archive_studio_id_index" ON "ready_list_archive" USING btree ("studio_id");--> statement-breakpoint
CREATE UNIQUE INDEX "appointment_external_id_key" ON "appointment" USING btree ("studio_id","external_id") WHERE "appointment"."external_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "patient_request_external_id_key" ON "patient_request" USING btree ("external_id","patient_id") WHERE "patient_request"."external_id" is not null;--> statement-breakpoint
ALTER TABLE "patient_request" ADD CONSTRAINT "patient_request_app_source" CHECK (("patient_request"."source" = 'app') = ("patient_request"."external_id" is not null));