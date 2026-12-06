import { createHash } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { appUser, archive, doctorProfile, studio } from '../db/schema';

/**
 * Esportazione completa dei dati di un archivio in formato aperto (JSON, RFC 8259).
 * Il formato è descritto in docs/esportazione.md. Le righe sono quelle del database, con i nomi
 * delle colonne: nulla si perde in una traduzione.
 */
export const EXPORT_FORMAT = 'mmg-esportazione';
/**
 * Versione del formato: la 2 dal D302, con i nomi nazionali delle tabelle dell'anagrafe regionale
 * (`registry_*`; prima avevano il nome dell'anagrafe di una regione), della provenienza
 * «registry» e delle colonne dell'anagrafica (`demographics`). Il resto è come nella 1
 * (docs/esportazione.md).
 */
export const EXPORT_VERSION = 2;

/** Tabelle esportate e come si collegano ai pazienti dell'archivio. */
export const PATIENT_TABLES = [
  'patient_choice',
  'exemption',
  'consent',
  'delegation',
  'clinical_entry',
  'therapeutic_plan',
  'therapy',
  'appointment',
  'patient_request',
  'prescription',
  'sick_leave_certificate',
  'service_execution',
  'supply_prescription',
  'pss_document',
  'template_certificate',
  'aft_activity',
  'historical_prescription',
  'registry_link',
  'registry_change',
  'registry_doctor_change',
  // La nota del paziente, con tutte le versioni (D315).
  'patient_note',
  // Genitori, tutori e familiari di riferimento, anche quelli tolti (D316).
  'patient_relative',
  // Certificati di infortunio all'INAIL, anche scartati (D318).
  'work_injury_certificate',
  // Certificati di malattia professionale all'INAIL, anche scartati (D320).
  'occupational_disease_certificate',
  // Le letture dei referti preparate per il medico, in attesa, confermate o scartate (D371).
  'lab_reading',
] as const;

export const ENTRY_TABLES = [
  'problem_detail',
  'diary_detail',
  'measurement_detail',
  'anamnesis_detail',
  'allergy_detail',
  'risk_factor_detail',
  'examination_detail',
  'vaccination_detail',
  'lab_result_detail',
  'report_detail',
  'attachment',
  'functional_status_detail',
  // Le voci delle sezioni del Profilo che mancavano al caso 476 (D309).
  'device_detail',
  'encounter_detail',
  'procedure_detail',
  'care_plan_detail',
  'organ_donation_detail',
  'disease_network_detail',
  // I numeri della storia ostetrica di un'anamnesi (D310).
  'anamnesis_count',
  // Gli accessi a domicilio delle note del diario (D353).
  'home_visit_detail',
] as const;

/** Tabelle collegate per ricetta: righe e invii esterni (richiesta, risposta, esito). */
export const PRESCRIPTION_TABLES = [
  'prescription_line',
  'external_submission',
  'prescription_check',
  'prescription_document',
  'reminder_delivery',
  // Ricetta rossa in DPCM (D270): modulo, NRE, invio, esito e annullamento della dematerializzata.
  'dpcm_prescription',
] as const;

/** Tabelle collegate per certificato: invii all'INPS e consegne di copia e attestato. */
export const CERTIFICATE_TABLES = ['certificate_submission', 'certificate_delivery'] as const;

/**
 * Tabelle collegate per Profilo Sanitario Sintetico: le chiamate al Gateway e al Fascicolo
 * regionale (tappa 11, D280) e la coda degli invii regionali.
 */
export const PSS_TABLES = ['fse_transmission', 'fse_regional_send'] as const;

/** Tabelle collegate per contatto del SIAP (D291): attività e prestazioni, atti da cui viene. */
export const SIAP_CONTACT_TABLES = ['siap_contact_service', 'siap_contact_act'] as const;

/**
 * Tabelle con una colonna `patient_id` o `entry_id` che non stanno nelle liste sopra, con il
 * motivo. Una prova controlla che ogni tabella del database sia in una delle tre liste.
 */
export const HANDLED_SEPARATELY: Record<string, string> = {
  patient: 'esportata per prima, filtrata per archivio',
  access_log: 'esportato nella sezione registro_accessi',
  attachment_content:
    'i file degli allegati: sezione allegati del JSON, cartella allegati/ nello ZIP',
  lab_reading_content:
    'i file delle letture dei referti in attesa o scartate: sezione letture_referti del JSON, cartella letture-referti/ nello ZIP',
  pss_file:
    'i PDF del Profilo Sanitario Sintetico: sezione documenti_profilo del JSON, cartella profilo-sanitario/ nello ZIP',
  registry_new_patient:
    'esportata per archivio: i nuovi assistiti segnalati dall’anagrafe regionale, anche quelli non registrati',
  // Per paziente e per archivio (D240).
  ppip_record:
    'le prestazioni aggiuntive dei pazienti dell’archivio e quelle nella sua distinta di pazienti passati poi a un altro archivio',
  patient_archive_move:
    'gli spostamenti dei pazienti dell’archivio e quelli dall’archivio o verso l’archivio',
  // Per paziente e per medico (D291), come le prestazioni aggiuntive.
  siap_contact:
    'i contatti del SIAP dei pazienti dell’archivio e quelli del titolare con pazienti passati poi a un altro archivio',
  // I file per l'INAIL hanno i certificati di un archivio solo (D318).
  work_injury_file_item: 'i certificati dei file per l’INAIL dell’archivio, insieme ai file',
  // Per certificato di infortunio (D319), come gli invii dei certificati di malattia.
  work_injury_submission:
    'gli invii all’INAIL dei certificati di infortunio, insieme ai certificati',
};

type Row = Record<string, unknown>;

/** Un solo parametro con un letterale di array Postgres: Drizzle espanderebbe un array JS in una tupla. */
const pgArray = (values: string[]) =>
  `{${values.map((v) => `"${v.replace(/["\\]/g, '\\$&')}"`).join(',')}}`;

const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

async function rows(db: Database, query: ReturnType<typeof sql>): Promise<Row[]> {
  return (await db.execute<Row>(query)).rows;
}

export async function buildExport(db: Database, archiveId: string, generatedAt: Date) {
  const [a] = await db
    .select({ archive, studio, owner: appUser, profile: doctorProfile })
    .from(archive)
    .innerJoin(studio, eq(studio.id, archive.studioId))
    .innerJoin(appUser, eq(appUser.id, archive.ownerUserId))
    .leftJoin(doctorProfile, eq(doctorProfile.userId, archive.ownerUserId))
    .where(eq(archive.id, archiveId));
  if (!a) throw new Error('Archivio non trovato');

  const tables: Record<string, Row[]> = {};
  tables.patient = await rows(
    db,
    sql`select * from patient where archive_id = ${archiveId} order by last_name, first_name, id`,
  );
  const patientIds = tables.patient.map((p) => p.id as string);
  const familyIds = [...new Set(tables.patient.map((p) => p.family_id).filter(Boolean))];
  tables.family = familyIds.length
    ? await rows(
        db,
        sql`select * from family where id = any(${pgArray(familyIds as string[])}::uuid[]) order by id`,
      )
    : [];

  for (const t of PATIENT_TABLES) {
    tables[t] = await rows(
      db,
      sql`select * from ${sql.identifier(t)} where patient_id = any(${pgArray(patientIds)}::uuid[]) order by id`,
    );
  }
  const entryIds = tables.clinical_entry!.map((e) => e.id as string);
  for (const t of ENTRY_TABLES) {
    const order =
      t === 'attachment' ? sql`id` : t === 'anamnesis_count' ? sql`entry_id, code` : sql`entry_id`;
    tables[t] = await rows(
      db,
      sql`select * from ${sql.identifier(t)} where entry_id = any(${pgArray(entryIds)}::uuid[]) order by ${order}`,
    );
  }

  const prescriptionIds = tables.prescription!.map((p) => p.id as string);
  for (const t of PRESCRIPTION_TABLES) {
    tables[t] = await rows(
      db,
      sql`select * from ${sql.identifier(t)} where prescription_id = any(${pgArray(prescriptionIds)}::uuid[]) order by id`,
    );
  }

  // Lotti di NRE da cui vengono i numeri delle ricette dell'archivio (D269), con la ricevuta del
  // servizio della regione.
  const lotIds = [
    ...new Set(tables.prescription!.map((p) => p.nre_lot_id).filter(Boolean)),
  ] as string[];
  tables.nre_lot = lotIds.length
    ? await rows(
        db,
        sql`select * from nre_lot where id = any(${pgArray(lotIds)}::uuid[]) order by received_at, id`,
      )
    : [];

  const certificateIds = tables.sick_leave_certificate!.map((c) => c.id as string);
  for (const t of CERTIFICATE_TABLES) {
    tables[t] = await rows(
      db,
      sql`select * from ${sql.identifier(t)} where certificate_id = any(${pgArray(certificateIds)}::uuid[]) order by id`,
    );
  }

  const pssIds = tables.pss_document!.map((d) => d.id as string);
  for (const t of PSS_TABLES) {
    tables[t] = await rows(
      db,
      sql`select * from ${sql.identifier(t)} where document_id = any(${pgArray(pssIds)}::uuid[]) order by id`,
    );
  }
  // Modelli scritti nello studio (tappa 13): anche questi sono dati del medico (regola 4).
  tables.studio_template = await rows(
    db,
    sql`select * from studio_template where studio_id = ${a.studio.id} order by id`,
  );
  // Autorizzazioni sull'archivio (tappa 14): chi ha potuto lavorarci, quando e perché, anche le
  // scadute e le revocate (regola 5: ogni accesso è tracciato, e il titolare lo porta con sé).
  tables.archive_grant = await rows(
    db,
    sql`select * from archive_grant where archive_id = ${archiveId} order by valid_from, id`,
  );
  // Nuovi assistiti segnalati dall'anagrafe regionale per questo archivio (D199), con l'esito di
  // ognuno.
  tables.registry_new_patient = await rows(
    db,
    sql`select * from registry_new_patient where archive_id = ${archiveId} order by id`,
  );
  // Prestazioni aggiuntive dei pazienti dell'archivio e quelle nella sua distinta, anche di pazienti
  // passati poi a un altro medico (D240): il compenso è del medico che le ha eseguite (regola 4).
  tables.ppip_record = await rows(
    db,
    sql`select * from ppip_record
        where patient_id = any(${pgArray(patientIds)}::uuid[]) or archive_id = ${archiveId}
        order by id`,
  );
  // Contatti del SIAP (D291): dei pazienti dell'archivio, e quelli del titolare con pazienti passati
  // poi a un altro archivio, come le prestazioni aggiuntive. Con le attività e gli atti di ognuno.
  tables.siap_contact = await rows(
    db,
    sql`select * from siap_contact
        where patient_id = any(${pgArray(patientIds)}::uuid[]) or doctor_id = ${a.archive.ownerUserId}
        order by occurred_on, id`,
  );
  const contactIds = tables.siap_contact.map((c) => c.id as string);
  for (const t of SIAP_CONTACT_TABLES) {
    tables[t] = await rows(
      db,
      sql`select * from ${sql.identifier(t)} where contact_id = any(${pgArray(contactIds)}::uuid[]) order by 1, 2, 3`,
    );
  }
  // Spostamenti fra gli archivi: dei pazienti dell'archivio, e quelli dall'archivio o verso (D240).
  tables.patient_archive_move = await rows(
    db,
    sql`select * from patient_archive_move
        where patient_id = any(${pgArray(patientIds)}::uuid[])
           or from_archive_id = ${archiveId} or to_archive_id = ${archiveId}
        order by moved_at, id`,
  );
  // File per l'INAIL dell'archivio (D318), come sono stati scritti, con i loro certificati.
  tables.work_injury_file = await rows(
    db,
    sql`select * from work_injury_file where archive_id = ${archiveId} order by created_at, id`,
  );
  const workInjuryFileIds = tables.work_injury_file.map((f) => f.id as string);
  tables.work_injury_file_item = await rows(
    db,
    sql`select * from work_injury_file_item
        where file_id = any(${pgArray(workInjuryFileIds)}::uuid[]) order by file_id, position`,
  );
  // Invii dei certificati di infortunio al servizio dei gestionali dell'INAIL (D319): messaggio,
  // tracciamento ed esito, mai voucher o credenziali.
  const workInjuryIds = tables.work_injury_certificate!.map((c) => c.id as string);
  tables.work_injury_submission = await rows(
    db,
    sql`select * from work_injury_submission
        where certificate_id = any(${pgArray(workInjuryIds)}::uuid[]) order by at, id`,
  );
  // Invii della distinta delle prestazioni aggiuntive (D212), con la distinta come è partita.
  tables.ppip_report = await rows(
    db,
    sql`select * from ppip_report where archive_id = ${archiveId} order by sent_at, id`,
  );
  // Invii della distinta ancora senza esito, con la distinta come è partita (D239).
  tables.ppip_sending = await rows(
    db,
    sql`select * from ppip_sending where archive_id = ${archiveId} order by started_at, id`,
  );
  // Segreteria confermata o tolta dal titolare per questo archivio (D181): tutte le decisioni.
  tables.archive_secretary = await rows(
    db,
    sql`select * from archive_secretary where archive_id = ${archiveId} order by seq`,
  );
  // Elenchi dello studio (tappa 14): suggeritori, posologie, pacchetti e contatti, anche archiviati.
  tables.studio_list_item = await rows(
    db,
    sql`select * from studio_list_item where studio_id = ${a.studio.id} order by id`,
  );
  // Informative per i pazienti (D317): testi dello studio, tutte le versioni.
  tables.studio_notice = await rows(
    db,
    sql`select * from studio_notice where studio_id = ${a.studio.id} order by seq`,
  );
  // Parametri dello studio (D312): unità proposta e limiti contro l'errore di battitura.
  tables.studio_measure_setting = await rows(
    db,
    sql`select * from studio_measure_setting where studio_id = ${a.studio.id} order by measure`,
  );
  // PDF del Profilo, con il CDA dentro e firmati: come gli allegati, nel JSON in base64.
  const pssFiles = pssIds.length
    ? (
        await db.execute<{
          id: string;
          document_id: string;
          kind: string;
          sha256: string;
          content: Buffer;
        }>(
          sql`select id, document_id, kind, sha256, content from pss_file
              where document_id = any(${pgArray(pssIds)}::uuid[]) order by document_id, created_at`,
        )
      ).rows.map((f) => ({
        id: f.id,
        documento: f.document_id,
        tipo: f.kind,
        sha256: f.sha256,
        contenuto_base64: Buffer.from(f.content).toString('base64'),
      }))
    : [];

  // File degli allegati (referti): nel JSON in base64, nello ZIP come file (D121).
  const attachmentIds = tables.attachment!.map((r) => r.id as string);
  const files = attachmentIds.length
    ? (
        await db.execute<{ id: string; content: Buffer }>(
          sql`select attachment_id as id, content from attachment_content
              where attachment_id = any(${pgArray(attachmentIds)}::uuid[]) order by attachment_id`,
        )
      ).rows.map((f) => {
        const meta = tables.attachment!.find((a) => a.id === f.id)!;
        return {
          id: f.id,
          nome: meta.filename as string,
          tipo: meta.media_type as string,
          sha256: meta.sha256 as string,
          contenuto_base64: Buffer.from(f.content).toString('base64'),
        };
      })
    : [];

  // File delle letture dei referti in attesa o scartate (D371): dopo la conferma il file è
  // l'allegato del referto, nella sezione allegati, e qui non c'è più.
  const readingIds = tables.lab_reading!.map((r) => r.id as string);
  const readingFiles = readingIds.length
    ? (
        await db.execute<{ id: string; content: Buffer }>(
          sql`select reading_id as id, content from lab_reading_content
              where reading_id = any(${pgArray(readingIds)}::uuid[]) order by reading_id`,
        )
      ).rows.map((f) => {
        const meta = tables.lab_reading!.find((r) => r.id === f.id)!;
        return {
          id: f.id,
          nome: meta.file_name as string,
          tipo: meta.media_type as string,
          sha256: meta.sha256 as string,
          contenuto_base64: Buffer.from(f.content).toString('base64'),
        };
      })
    : [];

  const exportedIds = Object.values(tables).flatMap((list) =>
    list.map((r) => String(r.id ?? r.entry_id)),
  );
  const history = await rows(
    db,
    sql`select * from change_history where row_id = any(${pgArray(exportedIds)}::text[]) order by id`,
  );
  const accessLog = await rows(
    db,
    sql`select * from access_log where patient_id = any(${pgArray(patientIds)}::uuid[])
        or (studio_id = ${a.studio.id} and patient_id is null and user_id = ${a.owner.id})
        order by seq`,
  );

  // Colonne di ogni sezione nell'ordine del database: servono al CSV anche per le tabelle vuote.
  const columnRows = await rows(
    db,
    sql`select table_name, column_name from information_schema.columns
        where table_schema = 'public'
          and table_name = any(${pgArray([...Object.keys(tables), 'change_history', 'access_log'])}::text[])
        order by table_name, ordinal_position`,
  );
  const columnsOf = (t: string) =>
    columnRows.filter((r) => r.table_name === t).map((r) => r.column_name as string);
  const colonne: Record<string, string[]> = Object.fromEntries(
    Object.keys(tables).map((t) => [t, columnsOf(t)]),
  );
  colonne.storico_modifiche = columnsOf('change_history');
  colonne.registro_accessi = columnsOf('access_log');

  const counts = Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.length]));
  return {
    formato: EXPORT_FORMAT,
    versione: EXPORT_VERSION,
    generato_il: generatedAt.toISOString(),
    studio: {
      id: a.studio.id,
      nome: a.studio.name,
      indirizzo: a.studio.address,
      tipo: a.studio.kind,
    },
    archivio: {
      id: a.archive.id,
      nome: a.archive.name,
      // Le scelte del titolare sul suo archivio: che cosa vede la segreteria (D30) e quali voci
      // del nomenclatore sono medicazioni avanzate (D238).
      impostazioni: {
        segreteria_legge_diario: a.archive.secretaryCanReadDiary,
        segreteria_legge_riepilogo: a.archive.secretaryCanReadSummary,
        medicazioni_avanzate: a.archive.advancedDressingCodes,
      },
    },
    medico: {
      id: a.owner.id,
      nome: a.owner.displayName,
      codice_regionale: a.profile?.regionalCode ?? null,
      asl: a.profile?.asl ?? null,
      codice_asl: a.profile?.aslCode ?? null,
    },
    tabelle: tables,
    colonne,
    storico_modifiche: history,
    registro_accessi: accessLog,
    allegati: files,
    documenti_profilo: pssFiles,
    letture_referti: readingFiles,
    conteggi: {
      ...counts,
      storico_modifiche: history.length,
      registro_accessi: accessLog.length,
      allegati: files.length,
      documenti_profilo: pssFiles.length,
      letture_referti: readingFiles.length,
    },
    impronte: Object.fromEntries(
      (
        [
          ...Object.entries(tables),
          ['storico_modifiche', history],
          ['registro_accessi', accessLog],
          ['allegati', files],
          ['documenti_profilo', pssFiles],
          ['letture_referti', readingFiles],
        ] as [string, unknown[]][]
      ).map(([k, v]) => [k, digest(v)]),
    ),
  };
}

export type ExportDocument = Awaited<ReturnType<typeof buildExport>>;
