-- Le richieste come in Ready! (D461): stati nuovi, presa in carico, scadenza, chi ha scritto e
-- conversazione. «In lavorazione» non è più uno stato: la richiesta con la domanda al paziente
-- diventa «in attesa del paziente», con la domanda nella conversazione; le altre restano da
-- trattare, prese in carico da chi le aveva in lavorazione.
-- Il vincolo dell'esito confronta lo stato con il tipo vecchio: si toglie e si rimette alla fine.
ALTER TABLE "patient_request" DROP CONSTRAINT "patient_request_outcome";--> statement-breakpoint
ALTER TABLE "patient_request" ALTER COLUMN "status" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "patient_request" ALTER COLUMN "status" SET DEFAULT 'open'::text;--> statement-breakpoint
DROP TYPE "public"."patient_request_status";--> statement-breakpoint
CREATE TYPE "public"."patient_request_status" AS ENUM('open', 'for_doctor', 'waiting_patient', 'done', 'rejected');--> statement-breakpoint
ALTER TABLE "patient_request" ADD COLUMN "taken_by" uuid;--> statement-breakpoint
ALTER TABLE "patient_request" ADD COLUMN "taken_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "patient_request" ADD COLUMN "due_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "patient_request" ADD COLUMN "written_by" text;--> statement-breakpoint
ALTER TABLE "patient_request" ADD COLUMN "messages" jsonb;--> statement-breakpoint
UPDATE "patient_request" AS r SET
  "status" = 'waiting_patient',
  "messages" = jsonb_build_array(jsonb_build_object(
    'da', 'studio',
    'autore', (SELECT u."display_name" FROM "app_user" u WHERE u."id" = r."handled_by"),
    'testo', btrim(substring(r."outcome" FROM 21)),
    'il', to_char(coalesce(r."handled_at", r."created_at") AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))),
  "outcome" = NULL,
  "taken_by" = r."handled_by",
  "taken_at" = coalesce(r."handled_at", r."created_at")
WHERE r."status" = 'in_progress' AND r."outcome" LIKE 'Chiesto al paziente: %';--> statement-breakpoint
UPDATE "patient_request" SET
  "status" = 'open',
  "taken_by" = "handled_by",
  "taken_at" = coalesce("handled_at", "created_at")
WHERE "status" = 'in_progress';--> statement-breakpoint
ALTER TABLE "patient_request" ALTER COLUMN "status" SET DEFAULT 'open'::"public"."patient_request_status";--> statement-breakpoint
ALTER TABLE "patient_request" ALTER COLUMN "status" SET DATA TYPE "public"."patient_request_status" USING "status"::"public"."patient_request_status";--> statement-breakpoint
ALTER TABLE "patient_request" ADD CONSTRAINT "patient_request_taken_by_app_user_id_fk" FOREIGN KEY ("taken_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "patient_request" ADD CONSTRAINT "patient_request_outcome" CHECK ("patient_request"."status" <> 'rejected' or coalesce(btrim("patient_request"."outcome"), '') <> '');
