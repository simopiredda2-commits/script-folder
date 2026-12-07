-- Collegamento alla scheda tecnica (RCP) dell'AIFA nell'anagrafica delle confezioni (D391).
ALTER TABLE "ref_drug" ADD COLUMN "rcp_link" text;
