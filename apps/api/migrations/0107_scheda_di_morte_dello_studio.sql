ALTER TABLE "studio" ADD COLUMN "death_certificates" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Aggiunto a mano: la scheda di morte è spenta per difetto (D434). Gli studi che ne hanno già
-- scritta una non scartata la tengono accesa: le loro schede restano in vista.
UPDATE "studio" SET "death_certificates" = true
WHERE EXISTS (
	SELECT 1 FROM "death_certificate" d
	JOIN "patient" p ON p."id" = d."patient_id"
	WHERE p."studio_id" = "studio"."id" AND d."status" <> 'discarded'
);
