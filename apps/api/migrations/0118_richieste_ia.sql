-- Le ricette preparate con il pulsante dell'IA da una richiesta, da convalidare dal medico (D462).
ALTER TABLE "patient_request" ADD COLUMN "assisted" jsonb;
