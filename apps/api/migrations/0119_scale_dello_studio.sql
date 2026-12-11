-- Le scale dello studio (D468): le scale che lo studio ha il diritto di usare, scritte da un titolare.
CREATE TABLE "studio_scale" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"studio_id" uuid NOT NULL,
	"scale_key" text NOT NULL,
	"version" integer NOT NULL,
	"name" text NOT NULL,
	"source" text NOT NULL,
	"instructions" text,
	"items" jsonb NOT NULL,
	"source_text" text NOT NULL,
	"declaration" text NOT NULL,
	"author_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"withdrawn_at" timestamp with time zone,
	"withdrawn_by" uuid,
	CONSTRAINT "studio_scale_form" CHECK ("studio_scale"."scale_key" ~ '^studio-[a-z0-9]+(-[a-z0-9]+)*$' and "studio_scale"."version" >= 1
        and jsonb_typeof("studio_scale"."items") = 'array'
        and ("studio_scale"."withdrawn_at" is null) = ("studio_scale"."withdrawn_by" is null))
);
--> statement-breakpoint
ALTER TABLE "studio_scale" ADD CONSTRAINT "studio_scale_studio_id_studio_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studio"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "studio_scale" ADD CONSTRAINT "studio_scale_author_user_id_app_user_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "studio_scale" ADD CONSTRAINT "studio_scale_withdrawn_by_app_user_id_fk" FOREIGN KEY ("withdrawn_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "studio_scale_studio_id_scale_key_version_index" ON "studio_scale" USING btree ("studio_id","scale_key","version");--> statement-breakpoint
-- Aggiunto a mano, come in 0110: storico, divieto di cancellazione e di modifica (D468). Una scala si
-- ritira, una volta sola, con chi e quando; nient'altro cambia: una versione nuova è una riga nuova.
CREATE OR REPLACE FUNCTION mmg_studio_scale_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.withdrawn_at IS NOT NULL THEN
    RAISE EXCEPTION 'Una scala ritirata non cambia più';
  END IF;
  IF (NEW.id, NEW.studio_id, NEW.scale_key, NEW.version, NEW.name, NEW.source, NEW.instructions,
      NEW.items, NEW.source_text, NEW.declaration, NEW.author_user_id, NEW.created_at)
     IS DISTINCT FROM
     (OLD.id, OLD.studio_id, OLD.scale_key, OLD.version, OLD.name, OLD.source, OLD.instructions,
      OLD.items, OLD.source_text, OLD.declaration, OLD.author_user_id, OLD.created_at) THEN
    RAISE EXCEPTION 'Una scala dello studio non si modifica: se ne scrive una versione nuova';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER studio_scale_guard BEFORE UPDATE ON studio_scale FOR EACH ROW EXECUTE FUNCTION mmg_studio_scale_guard();--> statement-breakpoint
CREATE TRIGGER studio_scale_history AFTER INSERT OR UPDATE ON studio_scale FOR EACH ROW EXECUTE FUNCTION mmg_record_change();--> statement-breakpoint
CREATE TRIGGER studio_scale_no_delete BEFORE DELETE ON studio_scale FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('Una scala dello studio non si cancella: si ritira');--> statement-breakpoint
CREATE TRIGGER studio_scale_no_truncate BEFORE TRUNCATE ON studio_scale FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('Le scale dello studio non si cancellano');
