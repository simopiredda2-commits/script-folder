-- L'anagrafe regionale degli assistiti è un contratto nazionale, attuato dal pacchetto della
-- regione (D302): le tabelle, le colonne e gli oggetti che portavano il nome dell'anagrafe del
-- Piemonte prendono un nome che non è di una regione. Sono rinomine: righe, storico e registro
-- restano come sono. Le righe dello storico già scritte tengono il nome di tabella di quando sono
-- state scritte (lo storico non si modifica); l'esportazione le prende per riga, non per tabella.
ALTER TABLE "aura_link" RENAME TO "registry_link";
--> statement-breakpoint
ALTER TABLE "aura_change" RENAME TO "registry_change";
--> statement-breakpoint
ALTER TABLE "aura_sync_run" RENAME TO "registry_sync_run";
--> statement-breakpoint
ALTER TABLE "aura_sync_run_studio" RENAME TO "registry_sync_run_studio";
--> statement-breakpoint
ALTER TABLE "aura_new_patient" RENAME TO "registry_new_patient";
--> statement-breakpoint
ALTER TABLE "aura_doctor_change" RENAME TO "registry_doctor_change";
--> statement-breakpoint
ALTER TABLE "registry_link" RENAME COLUMN "aura_id" TO "registry_id";
--> statement-breakpoint
ALTER TABLE "registry_new_patient" RENAME COLUMN "aura_id" TO "registry_id";
--> statement-breakpoint
-- L'anagrafica che manda l'anagrafe: «registry» diventa «demographics», per non confondere
-- l'anagrafica con l'anagrafe.
ALTER TABLE "registry_link" RENAME COLUMN "registry" TO "demographics";
--> statement-breakpoint
ALTER TABLE "registry_link" RENAME COLUMN "registry_dismissed" TO "demographics_dismissed";
--> statement-breakpoint
ALTER TABLE "registry_new_patient" RENAME COLUMN "registry" TO "demographics";
--> statement-breakpoint
-- Provenienza delle esenzioni e delle scelte: dall'anagrafe della regione.
ALTER TYPE "public"."data_source" RENAME VALUE 'aura' TO 'registry';
--> statement-breakpoint
ALTER TABLE "registry_change" RENAME CONSTRAINT "aura_change_patient_id_patient_id_fk" TO "registry_change_patient_id_patient_id_fk";
--> statement-breakpoint
ALTER TABLE "registry_change" RENAME CONSTRAINT "aura_change_studio_id_studio_id_fk" TO "registry_change_studio_id_studio_id_fk";
--> statement-breakpoint
ALTER TABLE "registry_doctor_change" RENAME CONSTRAINT "aura_doctor_change_decided" TO "registry_doctor_change_decided";
--> statement-breakpoint
ALTER TABLE "registry_doctor_change" RENAME CONSTRAINT "aura_doctor_change_decided_by_app_user_id_fk" TO "registry_doctor_change_decided_by_app_user_id_fk";
--> statement-breakpoint
ALTER TABLE "registry_doctor_change" RENAME CONSTRAINT "aura_doctor_change_from_archive_id_archive_id_fk" TO "registry_doctor_change_from_archive_id_archive_id_fk";
--> statement-breakpoint
ALTER TABLE "registry_doctor_change" RENAME CONSTRAINT "aura_doctor_change_patient_id_patient_id_fk" TO "registry_doctor_change_patient_id_patient_id_fk";
--> statement-breakpoint
ALTER TABLE "registry_doctor_change" RENAME CONSTRAINT "aura_doctor_change_status_known" TO "registry_doctor_change_status_known";
--> statement-breakpoint
ALTER TABLE "registry_doctor_change" RENAME CONSTRAINT "aura_doctor_change_studio_id_studio_id_fk" TO "registry_doctor_change_studio_id_studio_id_fk";
--> statement-breakpoint
ALTER TABLE "registry_doctor_change" RENAME CONSTRAINT "aura_doctor_change_to_archive_id_archive_id_fk" TO "registry_doctor_change_to_archive_id_archive_id_fk";
--> statement-breakpoint
ALTER TABLE "registry_doctor_change" RENAME CONSTRAINT "aura_doctor_change_to_doctor_user_id_app_user_id_fk" TO "registry_doctor_change_to_doctor_user_id_app_user_id_fk";
--> statement-breakpoint
ALTER TABLE "registry_doctor_change" RENAME CONSTRAINT "aura_doctor_change_two_archives" TO "registry_doctor_change_two_archives";
--> statement-breakpoint
ALTER TABLE "registry_link" RENAME CONSTRAINT "aura_link_patient_id_patient_id_fk" TO "registry_link_patient_id_patient_id_fk";
--> statement-breakpoint
ALTER TABLE "registry_new_patient" RENAME CONSTRAINT "aura_new_patient_archive_id_archive_id_fk" TO "registry_new_patient_archive_id_archive_id_fk";
--> statement-breakpoint
ALTER TABLE "registry_new_patient" RENAME CONSTRAINT "aura_new_patient_decided_by_app_user_id_fk" TO "registry_new_patient_decided_by_app_user_id_fk";
--> statement-breakpoint
ALTER TABLE "registry_new_patient" RENAME CONSTRAINT "aura_new_patient_doctor_user_id_app_user_id_fk" TO "registry_new_patient_doctor_user_id_app_user_id_fk";
--> statement-breakpoint
ALTER TABLE "registry_new_patient" RENAME CONSTRAINT "aura_new_patient_patient_id_patient_id_fk" TO "registry_new_patient_patient_id_patient_id_fk";
--> statement-breakpoint
ALTER TABLE "registry_new_patient" RENAME CONSTRAINT "aura_new_patient_registered_has_patient" TO "registry_new_patient_registered_has_patient";
--> statement-breakpoint
ALTER TABLE "registry_new_patient" RENAME CONSTRAINT "aura_new_patient_status_known" TO "registry_new_patient_status_known";
--> statement-breakpoint
ALTER TABLE "registry_new_patient" RENAME CONSTRAINT "aura_new_patient_studio_id_studio_id_fk" TO "registry_new_patient_studio_id_studio_id_fk";
--> statement-breakpoint
ALTER TABLE "registry_sync_run_studio" RENAME CONSTRAINT "aura_sync_run_studio_run_id_aura_sync_run_id_fk" TO "registry_sync_run_studio_run_id_registry_sync_run_id_fk";
--> statement-breakpoint
ALTER TABLE "registry_sync_run_studio" RENAME CONSTRAINT "aura_sync_run_studio_studio_id_studio_id_fk" TO "registry_sync_run_studio_studio_id_studio_id_fk";
--> statement-breakpoint
ALTER TABLE "patient_archive_move" RENAME CONSTRAINT "patient_archive_move_doctor_change_id_aura_doctor_change_id_fk" TO "patient_archive_move_doctor_change_id_registry_doctor_change_id_fk";
--> statement-breakpoint
ALTER INDEX "aura_change_pkey" RENAME TO "registry_change_pkey";
--> statement-breakpoint
ALTER INDEX "aura_doctor_change_patientId_unique" RENAME TO "registry_doctor_change_patientId_unique";
--> statement-breakpoint
ALTER INDEX "aura_doctor_change_pkey" RENAME TO "registry_doctor_change_pkey";
--> statement-breakpoint
ALTER INDEX "aura_link_patientId_unique" RENAME TO "registry_link_patientId_unique";
--> statement-breakpoint
ALTER INDEX "aura_link_pkey" RENAME TO "registry_link_pkey";
--> statement-breakpoint
ALTER INDEX "aura_new_patient_pkey" RENAME TO "registry_new_patient_pkey";
--> statement-breakpoint
ALTER INDEX "aura_sync_run_pkey" RENAME TO "registry_sync_run_pkey";
--> statement-breakpoint
ALTER INDEX "aura_sync_run_studio_pkey" RENAME TO "registry_sync_run_studio_pkey";
--> statement-breakpoint
ALTER INDEX "aura_change_patient_id_at_index" RENAME TO "registry_change_patient_id_at_index";
--> statement-breakpoint
ALTER INDEX "aura_change_studio_id_at_index" RENAME TO "registry_change_studio_id_at_index";
--> statement-breakpoint
ALTER INDEX "aura_doctor_change_from_archive_id_status_index" RENAME TO "registry_doctor_change_from_archive_id_status_index";
--> statement-breakpoint
ALTER INDEX "aura_doctor_change_to_doctor_user_id_status_index" RENAME TO "registry_doctor_change_to_doctor_user_id_status_index";
--> statement-breakpoint
ALTER INDEX "aura_new_patient_archive_id_status_index" RENAME TO "registry_new_patient_archive_id_status_index";
--> statement-breakpoint
ALTER INDEX "aura_new_patient_studio_id_aura_id_index" RENAME TO "registry_new_patient_studio_id_registry_id_index";
--> statement-breakpoint
ALTER INDEX "aura_sync_run_studio_run_id_studio_id_index" RENAME TO "registry_sync_run_studio_run_id_studio_id_index";
--> statement-breakpoint
-- I due trigger delle variazioni: il messaggio diceva il nome dell'anagrafe del Piemonte. Gli
-- argomenti di un trigger non si cambiano: si rifanno, con le stesse regole.
DROP TRIGGER "aura_change_immutable" ON "registry_change";
--> statement-breakpoint
CREATE TRIGGER registry_change_immutable BEFORE UPDATE OR DELETE ON registry_change
  FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('Le variazioni arrivate dall’anagrafe regionale non si modificano e non si cancellano');
--> statement-breakpoint
DROP TRIGGER "aura_change_no_truncate" ON "registry_change";
--> statement-breakpoint
CREATE TRIGGER registry_change_no_truncate BEFORE TRUNCATE ON registry_change
  FOR EACH STATEMENT EXECUTE FUNCTION mmg_forbid_change('Le variazioni arrivate dall’anagrafe regionale non si cancellano');
--> statement-breakpoint
ALTER TRIGGER "aura_doctor_change_history" ON "registry_doctor_change" RENAME TO "registry_doctor_change_history";
--> statement-breakpoint
ALTER TRIGGER "aura_doctor_change_no_delete" ON "registry_doctor_change" RENAME TO "registry_doctor_change_no_delete";
--> statement-breakpoint
ALTER TRIGGER "aura_doctor_change_no_truncate" ON "registry_doctor_change" RENAME TO "registry_doctor_change_no_truncate";
--> statement-breakpoint
ALTER TRIGGER "aura_link_history" ON "registry_link" RENAME TO "registry_link_history";
--> statement-breakpoint
ALTER TRIGGER "aura_link_history_update" ON "registry_link" RENAME TO "registry_link_history_update";
--> statement-breakpoint
ALTER TRIGGER "aura_link_no_delete" ON "registry_link" RENAME TO "registry_link_no_delete";
--> statement-breakpoint
ALTER TRIGGER "aura_link_no_truncate" ON "registry_link" RENAME TO "registry_link_no_truncate";
--> statement-breakpoint
ALTER TRIGGER "aura_new_patient_history" ON "registry_new_patient" RENAME TO "registry_new_patient_history";
--> statement-breakpoint
ALTER TRIGGER "aura_new_patient_no_delete" ON "registry_new_patient" RENAME TO "registry_new_patient_no_delete";
--> statement-breakpoint
ALTER TRIGGER "aura_new_patient_no_truncate" ON "registry_new_patient" RENAME TO "registry_new_patient_no_truncate";
--> statement-breakpoint
-- Il controllo di ogni notte è uno per regione, all'ora del pacchetto (D302): il giro scrive la
-- regione. Vuota nei giri di prima, che erano di tutte le regioni.
ALTER TABLE "registry_sync_run" ADD COLUMN "region" text;
