CREATE TYPE "public"."notice_kind" AS ENUM('studio', 'fascicolo', 'aft');--> statement-breakpoint
CREATE TABLE "studio_notice" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seq" bigint GENERATED ALWAYS AS IDENTITY (sequence name "studio_notice_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"studio_id" uuid NOT NULL,
	"kind" "notice_kind" NOT NULL,
	"title" text NOT NULL,
	"text" text NOT NULL,
	"author_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "studio_notice" ADD CONSTRAINT "studio_notice_studio_id_studio_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studio"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "studio_notice" ADD CONSTRAINT "studio_notice_author_user_id_app_user_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "studio_notice_studio_id_kind_seq_index" ON "studio_notice" USING btree ("studio_id","kind","seq");--> statement-breakpoint
-- Informative per i pazienti (D317): versioni che non si cambiano e non si cancellano.
CREATE TRIGGER studio_notice_history AFTER INSERT ON studio_notice FOR EACH ROW EXECUTE FUNCTION mmg_record_change();--> statement-breakpoint
CREATE TRIGGER studio_notice_immutable BEFORE UPDATE ON studio_notice FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('Le versioni dell''informativa non si cambiano: se ne salva una nuova');--> statement-breakpoint
CREATE TRIGGER studio_notice_no_delete BEFORE DELETE ON studio_notice FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('Le informative non si cancellano: si salva una versione nuova, anche vuota');--> statement-breakpoint
CREATE TRIGGER studio_notice_no_truncate BEFORE TRUNCATE ON studio_notice FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('Le informative non si cancellano');
