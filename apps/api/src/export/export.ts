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
 * «registry» e delle colonne dell'anagrafica (`demographics`). La 3 dal D389: gli allegati di
 * tutte le voci (la tabella attachment fra quelle dei pazienti), la dimensione di ogni file e la
 * scelta «Senza i file» (D380), con `allegati_con_i_file` e il contenuto vuoto. Il resto è come
 * nella 1 (docs/esportazione.md).
 */
export const EXPORT_VERSION = 3;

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
  // Segnalazioni delle malattie infettive all'ASL, anche scartate (D426).
  'infectious_disease_report',
  // Certificati medici introduttivi per l'INPS, anche scartati (D427).
  'disability_certificate',
  // Certificati medici mod. SS3 per l'INPS, anche scartati (D428).
  'ss3_certificate',
  // Schede di morte dell'ISTAT, anche scartate, con la consegna e le comunicazioni all'ASL (D430).
  'death_certificate',
  // Le letture dei referti preparate per il medico, in attesa, confermate o scartate (D371).
  'lab_reading',
  // I limiti delle schede delle linee guida scelti dal medico, anche quelli tolti (D445).
  'lab_limit',
  // Gli allegati di tutte le voci (D376, D389): referti, terapie, farmaci, visite ed esami, anche i
  // tolti; prima, solo dei referti, fra le tabelle delle voci.
  'attachment',
  // Le tracce dei documenti tolti perché di un altro paziente e le segnalazioni (D397).
  'attachment_trace',
  'attachment_flag',
  // Le scelte sui documenti: da analizzare dal medico o chiusi con i dati in cartella (D472).
  'attachment_review',
  // Le scansioni dal telefono chieste per una voce, con com'è finita ciascuna (D418).
  'phone_scan',
  // E quelle con lo scanner di un PC dello studio (D433), con il PC, lo scanner e le scelte.
  'scanner_scan',
  // I campi della scheda per paziente scritti a mano, come il CAD della gestione integrata (D410).
  'integrated_care_value',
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
  'functional_status_detail',
  // Le voci delle sezioni del Profilo che mancavano al caso 476 (D309).
  'device_detail',
  'encounter_detail',
  'procedure_detail',
  'care_plan_detail',
  'organ_donation_detail',
  'disease_network_detail',
  // Dati nuovi fuori dal dispositivo medico (D385, D420).
  'screening_detail',
  'work_detail',
  // Volontà del paziente e consenso informato (D421).
  'advance_directive_detail',
  'informed_consent_detail',
  // Il diario della terapia anticoagulante (D422).
  'anticoagulation_detail',
  // Le glicemie del glucometro del paziente (D424).
  'glucose_diary_detail',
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
    'i file degli allegati: sezione allegati del JSON, cartella allegati/ nello ZIP; senza, se si sceglie «Senza i file»',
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
  // La chat interna (D479) non è la cartella: i messaggi sono anche dei colleghi, che scrivono
  // sapendo che spariscono dopo 10 giorni, e un'esportazione li terrebbe per sempre.
  chat_message:
    'non si esporta: la chat interna dura 10 giorni e i messaggi sono anche dei colleghi; ciò che serve al paziente sta nella sua cartella',
};

type Row = Record<string, unknown>;

/** Un solo parametro con un letterale di array Postgres: Drizzle espanderebbe un array JS in una tupla. */
const pgArray = (values: string[]) =>
  `{${values.map((v) => `"${v.replace(/["\\]/g, '\\$&')}"`).join(',')}}`;

/**
 * Impronta di una sezione: SHA-256 del suo JSON, come JSON.stringify, ma riga per riga, senza un
 * testo solo con tutta la sezione (D441): il registro degli accessi di anni è grande.
 */
const digest = (list: readonly unknown[]) => {
  const hash = createHash('sha256').update('[');
  list.forEach((item, i) => hash.update(i ? `,${JSON.stringify(item)}` : JSON.stringify(item)));
  return hash.update(']').digest('hex');
};

async function rows(db: Database, query: ReturnType<typeof sql>): Promise<Row[]> {
  return (await db.execute<Row>(query)).rows;
}

/** Un file dell'esportazione: con il contenuto in base64, o senza (D380). */
export interface ExportedFile {
  id: string;
  nome: string;
  tipo: string;
  dimensione: number;
  sha256: string;
  contenuto_base64: string | null;
}

/**
 * La sezione dei file di una tabella (allegati, letture dei referti), nell'ordine della tabella:
 * l'elenco con nome, tipo, dimensione e impronta; il contenuto solo con i file.
 */
async function fileSection(
  db: Database,
  meta: Row[],
  withFiles: boolean,
  contentTable: string,
  keyColumn: string,
  name: (r: Row) => { nome: string; tipo?: string },
): Promise<ExportedFile[]> {
  if (meta.length === 0) return [];
  // I file che ci sono: di una lettura confermata il file è passato all'allegato del referto (D371).
  const content = new Map<string, Buffer | null>();
  for (const f of (
    await db.execute<{ id: string; content: Buffer | null }>(
      sql`select ${sql.identifier(keyColumn)} as id, ${withFiles ? sql`content` : sql`null`} as content
          from ${sql.identifier(contentTable)}
          where ${sql.identifier(keyColumn)} = any(${pgArray(meta.map((r) => r.id as string))}::uuid[])`,
    )
  ).rows)
    content.set(f.id, f.content ? Buffer.from(f.content) : null);
  // Le righe sono già nell'ordine dell'identificativo, come prima l'ordine dei file (D121).
  return meta
    .filter((r) => content.has(r.id as string))
    .map((r) => {
      const c = content.get(r.id as string);
      const named = name(r);
      return {
        id: r.id as string,
        nome: named.nome,
        tipo: named.tipo ?? (r.media_type as string),
        dimensione: Number(r.size_bytes),
        sha256: r.sha256 as string,
        contenuto_base64: c ? c.toString('base64') : null,
      };
    });
}

/**
 * Che cosa entra dei file (D380): con i file degli allegati (per difetto) o solo l'elenco, con le
 * impronte. Senza i file mancano anche quelli delle letture dei referti; i PDF del Profilo, fatti
 * dal programma, restano.
 */
export interface ExportOptions {
  attachmentFiles?: boolean;
  /**
   * Con il contenuto dei file (per difetto). Senza, il documento ha solo gli elenchi e il
   * contenuto si legge un file per volta, scrivendo l'esportazione (D441, `export/stream.ts`).
   */
  contents?: boolean;
}

/** Le sezioni dei file e dove sta il loro contenuto (le stesse tabelle di buildExport). */
export const FILE_SECTIONS = {
  allegati: { table: 'attachment_content', key: 'attachment_id' },
  documenti_profilo: { table: 'pss_file', key: 'id' },
  letture_referti: { table: 'lab_reading_content', key: 'reading_id' },
  scansioni_telefono: { table: 'phone_scan_content', key: 'scan_id' },
  scansioni_scanner: { table: 'scanner_scan_content', key: 'scan_id' },
} as const;

export type FileSectionName = keyof typeof FILE_SECTIONS;

/** Il contenuto di un file dell'esportazione, letto da solo (D441); null se non c'è più. */
export async function exportFileContent(
  db: Database,
  section: FileSectionName,
  id: string,
): Promise<Uint8Array | null> {
  const { table, key } = FILE_SECTIONS[section];
  const found = await db.execute<{ content: Uint8Array | null }>(
    sql`select content from ${sql.identifier(table)} where ${sql.identifier(key)} = ${id}`,
  );
  return found.rows[0]?.content ?? null;
}

export async function buildExport(
  db: Database,
  archiveId: string,
  generatedAt: Date,
  options: ExportOptions = {},
) {
  const withFiles = options.attachmentFiles ?? true;
  const contents = options.contents ?? true;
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
    const order = t === 'anamnesis_count' ? sql`entry_id, code` : sql`entry_id`;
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
  // Le ricerche dei pazienti salvate dal titolare, con i criteri che ha scritto lui (D392).
  tables.saved_patient_search = await rows(
    db,
    sql`select * from saved_patient_search where user_id = ${a.archive.ownerUserId} order by name, id`,
  );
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
  // Invii della scheda per paziente del governo clinico (D410), con la scheda come è partita.
  tables.integrated_care_sending = await rows(
    db,
    sql`select * from integrated_care_sending where archive_id = ${archiveId} order by started_at, id`,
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
  // Scale dello studio (D468): tutte le versioni, anche quelle ritirate, con il testo scritto.
  tables.studio_scale = await rows(
    db,
    sql`select * from studio_scale where studio_id = ${a.studio.id} order by scale_key, version`,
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
          content: Buffer | null;
        }>(
          sql`select id, document_id, kind, sha256, ${contents ? sql`content` : sql`null`} as content
              from pss_file
              where document_id = any(${pgArray(pssIds)}::uuid[]) order by document_id, created_at`,
        )
      ).rows.map((f) => ({
        id: f.id,
        documento: f.document_id,
        tipo: f.kind,
        sha256: f.sha256,
        contenuto_base64: f.content ? Buffer.from(f.content).toString('base64') : null,
      }))
    : [];

  // File degli allegati di tutte le voci: nel JSON in base64, nello ZIP come file (D121, D376).
  // Senza i file (D380) l'elenco resta, con l'impronta di ciascuno: si sa che cosa manca.
  const files = await fileSection(
    db,
    tables.attachment!,
    withFiles && contents,
    'attachment_content',
    'attachment_id',
    (a) => ({ nome: a.filename as string }),
  );

  // File delle letture dei referti in attesa o scartate (D371): dopo la conferma il file è
  // l'allegato del referto, nella sezione allegati, e qui non c'è più.
  const readingFiles = await fileSection(
    db,
    tables.lab_reading!,
    withFiles && contents,
    'lab_reading_content',
    'reading_id',
    (r) => ({ nome: r.file_name as string }),
  );

  // I PDF arrivati dal telefono e non ancora confermati né scartati (D418): dopo la conferma il
  // file è un allegato della voce, nella sezione allegati; scartato, non c'è più.
  const scanFiles = await fileSection(
    db,
    tables.phone_scan!,
    withFiles && contents,
    'phone_scan_content',
    'scan_id',
    () => ({ nome: 'scansione.pdf', tipo: 'application/pdf' }),
  );

  // I PDF arrivati dallo scanner di un PC e non ancora confermati né scartati (D433), come quelli
  // dal telefono.
  const desktopScanFiles = await fileSection(
    db,
    tables.scanner_scan!,
    withFiles && contents,
    'scanner_scan_content',
    'scan_id',
    () => ({ nome: 'scansione.pdf', tipo: 'application/pdf' }),
  );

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
      // I dati che il medico scrive per la ricetta bianca elettronica (D447).
      numero_iscrizione_albo: a.profile?.orderNumber ?? null,
      specializzazione_sistema_ts: a.profile?.tsSpecialization ?? null,
      specializzazione_clinica: a.profile?.clinicalSpecialization ?? null,
    },
    tabelle: tables,
    colonne,
    storico_modifiche: history,
    registro_accessi: accessLog,
    /**
     * Con i file degli allegati, delle letture dei referti e delle scansioni dal telefono e dallo
     * scanner (D380, D418, D433). Se è falso, le sezioni allegati, letture_referti,
     * scansioni_telefono e scansioni_scanner hanno l'elenco con le impronte e il contenuto vuoto.
     */
    allegati_con_i_file: withFiles,
    allegati: files,
    documenti_profilo: pssFiles,
    letture_referti: readingFiles,
    scansioni_telefono: scanFiles,
    scansioni_scanner: desktopScanFiles,
    conteggi: {
      ...counts,
      storico_modifiche: history.length,
      registro_accessi: accessLog.length,
      allegati: files.length,
      documenti_profilo: pssFiles.length,
      letture_referti: readingFiles.length,
      scansioni_telefono: scanFiles.length,
      scansioni_scanner: desktopScanFiles.length,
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
