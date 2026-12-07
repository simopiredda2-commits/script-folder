-- Collegamenti dell'anagrafica AIFA alla scheda tecnica (RCP) e al foglio illustrativo (FI) del farmaco (D391).
ALTER TABLE "ref_drug" ADD COLUMN "rcp_link" text;--> statement-breakpoint
ALTER TABLE "ref_drug" ADD COLUMN "fi_link" text;