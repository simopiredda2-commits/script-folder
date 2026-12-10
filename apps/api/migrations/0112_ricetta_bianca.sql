ALTER TABLE "doctor_profile" ADD COLUMN "order_number" text;--> statement-breakpoint
ALTER TABLE "doctor_profile" ADD COLUMN "ts_specialization" text;--> statement-breakpoint
ALTER TABLE "doctor_profile" ADD COLUMN "clinical_specialization" text;--> statement-breakpoint
ALTER TABLE "prescription_line" ADD COLUMN "pain_therapy" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- La lettera della specializzazione delle credenziali del Sistema TS (codSpecializzazione), dalla
-- classificazione delle specifiche della ricetta bianca del 12/11/2026 (D447).
ALTER TABLE "doctor_profile" ADD CONSTRAINT "doctor_profile_ts_specialization_check" CHECK ("ts_specialization" IS NULL OR "ts_specialization" IN ('A', 'B', 'C', 'D', 'F', 'G', 'H', 'I', 'K', 'P', 'T', 'U', 'X', 'Z'));
