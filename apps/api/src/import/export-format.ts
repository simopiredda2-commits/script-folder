import { createHash } from 'node:crypto';
import {
  ACT_STATE_DB,
  ALLERGY_AGENT_DB,
  ALLERGY_CRITICALITY_DB,
  ALLERGY_KIND_DB,
  ANAMNESIS_KIND,
  CONTACT_KIND,
  drugItemKey,
  importDestination,
  keyOf,
  MEASURES,
  MOTOR_CAPACITIES,
  PATIENT_STATUSES,
  pregnancyCountField,
  PROBLEM_CATEGORY_KIND,
  PROBLEM_STATUS_KIND,
  relativeByCode,
  REMINDER_CHANNELS,
  SCREENING_PROGRAM_DB,
  SCREENING_RESULT_DB,
  SCREENING_TEST_DB,
  WORK_INSURED_KIND_DB,
  WORK_SECTOR_DB,
  ADVANCE_DIRECTIVE_ACT_DB,
  ADVANCE_DIRECTIVE_FORM_DB,
  INFORMED_CONSENT_MODE_DB,
  INFORMED_CONSENT_OUTCOME_DB,
  ANTICOAGULANT_DOSE_UNIT_DB,
  INR_SOURCE_DB,
  anticoagulantDosesText,
  GLUCOSE_MOMENT_DB,
  GLUCOSE_SOURCE_DB,
  glucoseReadingsText,
  type GlucoseMoment,
  type GlucoseUnit,
  type ImportDestinationKey,
} from '@mmg/domain';
import type { ImportMapping } from './mapping';
import {
  columnLetter,
  type ExportAttachment,
  type ExportAttachmentOwner,
  FileRejected,
  type ImportTable,
} from './table';

/** I tipi di voce che portano il loro documento nella voce importata (D421). */
const ENTRY_ATTACHMENT_DESTINATIONS = {
  advance_directive: 'dat',
  informed_consent: 'consenso_informato',
} as const;

/**
 * La nostra esportazione completa (`mmg-esportazione`, versioni 1 e 2, docs/esportazione.md) come
 * file da importare in un altro studio che usa il programma (tappa 15). Le righe del database
 * diventano tabelle già smistate, una per menu, con il codice fiscale del paziente al posto degli
 * identificativi interni, e la mappatura è proposta già fatta. Gli identificativi d'origine delle
 * righe evitano i doppioni se l'esportazione si importa due volte.
 *
 * Prima di tutto si controllano le impronte di ogni tabella (SHA-256 del JSON, come le calcola
 * l'esportazione): un file cambiato dopo l'esportazione non entra.
 *
 * Restano fuori, e il rapporto lo dice: voci annullate, referti con gli allegati, piani
 * terapeutici, consensi, deleghe, scelte, nuclei familiari, appuntamenti, certificati, Profilo
 * sanitario, la nota del paziente e i problemi collegati alle voci (D315), piano di cura,
 * donazione degli organi, reti di patologia e le visite legate agli interventi (D322), il codice
 * AIC dei vaccini, registro e storico dello studio d'origine (restano nel file, verificabili).
 */

type Row = Record<string, unknown>;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const text = (v: unknown): string =>
  v === null || v === undefined
    ? ''
    : typeof v === 'string'
      ? v
      : typeof v === 'number' || typeof v === 'boolean'
        ? String(v)
        : JSON.stringify(v);
const yes = (v: unknown) => (v === true ? '1' : v === false ? '0' : '');
/** Una data o un istante del database come data AAAA-MM-GG. */
const day = (v: unknown) => text(v).slice(0, 10);

/**
 * Le righe di una destinazione, con le intestazioni uguali alle etichette del catalogo, e la parte
 * della mappatura già fatta (anche per il Profilo in CDA2, D322).
 */
export function destinationTable(
  name: string,
  destination: ImportDestinationKey,
  rows: Record<string, string>[],
): { table: ImportTable; part: ImportMapping['parti'][number] } | null {
  if (!rows.length) return null;
  const d = importDestination(destination)!;
  const keys = d.fields.map((f) => f.key).filter((k) => rows.some((r) => (r[k] ?? '') !== ''));
  const labels = keys.map((k) => d.fields.find((f) => f.key === k)!.label);
  return {
    table: {
      name,
      width: keys.length,
      records: [
        { line: 1, cells: labels },
        ...rows.map((r, i) => ({ line: i + 2, cells: keys.map((k) => r[k] ?? '') })),
      ],
    },
    part: {
      tabella: name,
      intestazione: 1,
      destinazione: destination,
      campi: Object.fromEntries(
        keys.map((k, i) => [k, { colonna: { lettera: columnLetter(i), nome: labels[i]! } }]),
      ),
    },
  };
}

export interface ExportRead {
  tables: ImportTable[];
  mapping: ImportMapping;
  notes: string[];
  attachments: ExportAttachment[];
}

/**
 * Gli allegati attivi delle voci (D376, D398), con il codice fiscale del paziente e la voce: quello
 * di una terapia va nella voce del suo farmaco, come nello spostamento (D397), perché la terapia
 * importata ha un altro identificativo. Il file c'è se la sezione «allegati» ha il contenuto.
 */
function exportAttachments(
  rows: (name: string) => Row[],
  cfOf: Map<string, string>,
  listed: unknown,
): ExportAttachment[] {
  const therapies = new Map(rows('therapy').map((t) => [text(t.id), t]));
  const files = new Map(
    (Array.isArray(listed) ? listed.filter(isObject) : []).map((f) => [text(f.id), f]),
  );
  // Le voci a cui vanno i documenti (D421): DAT e consensi in vigore, importati con i dati.
  const entryDestinations = new Map(
    rows('clinical_entry')
      .filter((e) => e.status === 'active' && text(e.kind) in ENTRY_ATTACHMENT_DESTINATIONS)
      .map((e) => [
        text(e.id),
        ENTRY_ATTACHMENT_DESTINATIONS[text(e.kind) as keyof typeof ENTRY_ATTACHMENT_DESTINATIONS],
      ]),
  );
  const out: ExportAttachment[] = [];
  for (const a of rows('attachment')) {
    if (a.removed_at) continue;
    const destination = a.entry_id ? entryDestinations.get(text(a.entry_id)) : undefined;
    if (a.entry_id && !destination) continue;
    const t = a.therapy_id ? therapies.get(text(a.therapy_id)) : undefined;
    const kind = a.item_kind;
    const owner: ExportAttachmentOwner | null = destination
      ? { entryDestination: destination, entryOrigin: text(a.entry_id) }
      : t
        ? {
            itemKind: 'farmaco',
            itemKey: drugItemKey({
              drugAic: text(t.drug_aic) || null,
              activeIngredient: text(t.active_ingredient) || null,
              drugName: text(t.drug_name) || null,
            }),
            itemLabel: text(t.drug_name),
          }
        : kind === 'farmaco' || kind === 'prestazione'
          ? {
              itemKind: kind === 'farmaco' ? 'farmaco' : 'prestazione',
              itemKey: text(a.item_key),
              itemLabel: text(a.item_label),
            }
          : null;
    if (!owner || ('itemKind' in owner && (!owner.itemKey || !owner.itemLabel))) continue;
    const b64 = files.get(text(a.id))?.contenuto_base64;
    out.push({
      id: text(a.id),
      fiscalCode: cfOf.get(text(a.patient_id)) ?? '',
      owner,
      name: text(a.filename),
      mediaType: text(a.media_type),
      size: Number(a.size_bytes),
      sha256: text(a.sha256),
      createdAt: text(a.created_at) || null,
      content: typeof b64 === 'string' ? new Uint8Array(Buffer.from(b64, 'base64')) : null,
    });
  }
  return out;
}

export function exportTables(doc: Record<string, unknown>): ExportRead {
  const tabelle = doc.tabelle;
  const impronte = doc.impronte;
  if (!isObject(tabelle) || !isObject(impronte))
    throw new FileRejected('Esportazione incompleta: mancano le tabelle o le impronte.');
  // Impronte: lo stesso calcolo dell'esportazione, tabella per tabella.
  for (const [name, rows] of Object.entries(tabelle)) {
    const digest = createHash('sha256').update(JSON.stringify(rows)).digest('hex');
    if (impronte[name] !== digest)
      throw new FileRejected(
        `L’esportazione è stata modificata dopo essere stata creata (tabella «${name.slice(0, 60)}»): non si importa.`,
      );
  }
  const rows = (name: string): Row[] => {
    const v = tabelle[name];
    return Array.isArray(v) ? v.filter(isObject) : [];
  };
  const cfOf = new Map(rows('patient').map((p) => [text(p.id), text(p.fiscal_code)]));
  const byEntry = (name: string) => new Map(rows(name).map((r) => [text(r.entry_id), r]));
  const notes: string[] = [];

  const patients = rows('patient').map((p) => ({
    codiceFiscale: text(p.fiscal_code),
    cognome: text(p.last_name),
    nome: text(p.first_name),
    sesso: text(p.sex),
    nascita: day(p.birth_date),
    luogoNascitaCodice: text(p.birth_place_code),
    luogoNascita: text(p.birth_place_name),
    telefono: text(p.phone),
    email: text(p.email),
    residenzaVia: text(p.residence_street),
    residenzaCivico: text(p.residence_number),
    residenzaCap: text(p.residence_postal_code),
    residenzaComune: text(p.residence_town),
    residenzaProvincia: text(p.residence_province),
    domicilio: text(p.domicile),
    asl: text(p.asl),
    distretto: text(p.district),
    tipoAssistenza: text(p.assistance_type),
    stato: PATIENT_STATUSES.find((s) => s.db === p.status)?.key ?? '',
    decedutoIl: day(p.deceased_on),
    causaDecesso: text(p.death_cause_icd),
    tesseraTeam: text(p.foreign_health_card),
    enteEstero: text(p.foreign_institution),
    professione: text(p.occupation),
    condizioneProfessionale: text(p.employment_condition),
    emailDatoreLavoro: text(p.employer_email),
    canalePromemoria: REMINDER_CHANNELS.find((c) => c.db === p.reminder_channel)?.key ?? '',
    recapitoPromemoria: text(p.reminder_contact),
    canaleSceltoIl: day(p.reminder_channel_chosen_on),
  }));

  // Esenzioni: solo quelle in vigore; le annullate (D197) restano nell'esportazione.
  const annulledExemptions = rows('exemption').filter((e) => text(e.annulled_at) !== '').length;
  if (annulledExemptions)
    notes.push(
      `${annulledExemptions} esenzioni annullate nello studio d’origine: non si importano`,
    );
  const exemptions = rows('exemption')
    .filter((e) => text(e.annulled_at) === '')
    .map((e) => ({
      codiceFiscale: cfOf.get(text(e.patient_id)) ?? '',
      codice: text(e.code),
      dal: day(e.valid_from),
      al: day(e.valid_to),
      codiceRicetta: text(e.prescription_code),
      idOrigine: text(e.id),
    }));

  // Voci cliniche: solo quelle in vigore; le annullate restano nell'esportazione.
  const entries = rows('clinical_entry');
  const annulled = entries.filter((e) => e.status !== 'active').length;
  if (annulled) notes.push(`${annulled} voci annullate nello studio d’origine: non si importano`);
  const active = entries.filter((e) => e.status === 'active');
  const common = (e: Row) => ({
    codiceFiscale: cfOf.get(text(e.patient_id)) ?? '',
    data: day(e.occurred_on),
    note: text(e.notes),
    riservata: yes(e.reserved),
    oscurata: yes(e.obscured),
    idOrigine: text(e.id),
  });
  const details = {
    problem: byEntry('problem_detail'),
    allergy: byEntry('allergy_detail'),
    diary: byEntry('diary_detail'),
    anamnesis: byEntry('anamnesis_detail'),
    risk_factor: byEntry('risk_factor_detail'),
    examination: byEntry('examination_detail'),
    functional_status: byEntry('functional_status_detail'),
    measurement: byEntry('measurement_detail'),
    vaccination: byEntry('vaccination_detail'),
    lab_result: byEntry('lab_result_detail'),
    // Le sezioni del Profilo aggiunte per il caso 476 (D309), importate dal D322.
    device: byEntry('device_detail'),
    procedure: byEntry('procedure_detail'),
    encounter: byEntry('encounter_detail'),
    // Dati nuovi fuori dal dispositivo medico (D420).
    screening: byEntry('screening_detail'),
    work: byEntry('work_detail'),
    // Volontà del paziente e consenso informato (D421).
    advance_directive: byEntry('advance_directive_detail'),
    informed_consent: byEntry('informed_consent_detail'),
    // Il diario della terapia anticoagulante (D422).
    anticoagulation: byEntry('anticoagulation_detail'),
    // Le glicemie del glucometro del paziente (D424).
    glucose_diary: byEntry('glucose_diary_detail'),
  };
  const of = (kind: keyof typeof details) =>
    active
      .filter((e) => e.kind === kind)
      .flatMap((e) => {
        const d = details[kind].get(text(e.id));
        return d ? [{ e, d }] : [];
      });
  // I documenti dell'invio dei certificati introduttivi (D437), come i certificati.
  const sendingDocuments = rows('attachment').filter(
    (a) => a.disability_certificate_id && !a.removed_at,
  ).length;
  if (sendingDocuments)
    notes.push(
      `${sendingDocuments} documenti dell’invio dei certificati introduttivi: non si importano da qui (restano nell’esportazione)`,
    );
  const reports = active.filter((e) => e.kind === 'report').length;
  if (reports)
    notes.push(
      `${reports} referti con allegati: non si importano da qui (gli allegati restano nell’esportazione)`,
    );
  // Gli allegati di terapie, farmaci, visite ed esami (D376, D398): si scrivono dopo i dati, nella
  // voce dello stesso paziente. Il file è nell'esportazione caricata o arriva dopo, da solo: la
  // pagina dell'importazione toglie i file da un'esportazione che supera il tetto e li manda uno
  // per uno, e il servizio li confronta con dimensione e impronta dell'elenco.
  const withFiles = doc.allegati_con_i_file !== false;
  const attachments = withFiles ? exportAttachments(rows, cfOf, doc.allegati) : [];
  if (attachments.length) {
    const later = attachments.filter((a) => a.content === null).length;
    notes.push(
      `${attachments.length} allegati di terapie, farmaci, visite, esami, DAT e consensi informati: si scrivono dopo i dati, nella voce dello stesso paziente, ognuno con la sua impronta${later ? `; ${later} file arrivano dopo i dati, uno per uno` : ''}`,
    );
  }
  // Tracce e segnalazioni dei documenti del paziente sbagliato (D397) restano nell'esportazione.
  const traces = rows('attachment_trace').length;
  if (traces)
    notes.push(
      `${traces} tracce di documenti tolti perché di un altro paziente: restano nell’esportazione, non si importano`,
    );
  const flagged = rows('attachment_flag').filter((f) => !f.closed_at).length;
  if (flagged && attachments.length)
    notes.push(
      `${flagged} allegati segnalati come di un altro paziente: si importano senza la segnalazione, da controllare`,
    );
  const toAnalyze = rows('attachment_review').filter(
    (r) => r.route === 'for_doctor' && !r.closed_at,
  ).length;
  if (toAnalyze && attachments.length)
    notes.push(
      `${toAnalyze} documenti da analizzare dal medico: si importano senza il segno, da controllare`,
    );
  // Un'esportazione «Senza i file» (D380): gli allegati sono solo nell'elenco, senza il file.
  if (!withFiles) {
    const listed = Array.isArray(doc.allegati) ? doc.allegati.length : 0;
    notes.push(
      `Esportazione senza i file degli allegati: ${listed} allegati solo nell’elenco, con l’impronta; non si importano`,
    );
  }
  // I problemi collegati alle voci (D315): le voci si importano, i collegamenti no.
  const linked = active.filter(
    (e) => Array.isArray(e.linked_problem_ids) && e.linked_problem_ids.length > 0,
  ).length;
  if (linked)
    notes.push(
      `${linked} voci collegate a problemi: i collegamenti non si importano da qui (restano nell’esportazione)`,
    );
  // Gli accessi a domicilio delle note del diario (D353): la nota si importa, ore, assistenza e
  // voci no. Restano nell'esportazione, e si dice quanti sono.
  const activeIds = new Set(active.map((e) => text(e.id)));
  const homeVisits = rows('home_visit_detail').filter((r) =>
    activeIds.has(text(r.entry_id)),
  ).length;
  if (homeVisits)
    notes.push(
      `${homeVisits} accessi a domicilio: ore, assistenza e voci da rendicontare non si importano da qui (restano nell’esportazione)`,
    );
  // Protesi, interventi, visite e ricoveri si importano (D322); piano di cura, donazione degli
  // organi e reti di patologia no: restano nell'esportazione, e si dice quante sono.
  const profileOnly = active.filter((e) =>
    ['care_plan', 'organ_donation', 'disease_network'].includes(text(e.kind)),
  ).length;
  if (profileOnly)
    notes.push(
      `${profileOnly} voci di piano di cura, donazione degli organi o reti di patologia: non si importano da qui (restano nell’esportazione)`,
    );
  // Gli interventi si importano; il loro legame con una visita o un ricovero no, come i problemi
  // collegati.
  const linkedProcedures = of('procedure').filter(({ d }) => text(d.encounter_entry_id)).length;
  if (linkedProcedures)
    notes.push(
      `${linkedProcedures} interventi legati a una visita o a un ricovero: il legame non si importa da qui (resta nell’esportazione)`,
    );
  // I dati in codice (D310): il LOINC degli esami e i numeri della storia ostetrica si importano
  // (D322); il codice AIC del vaccino no, perché l'importazione delle vaccinazioni non lo ha.
  const codedVaccines = of('vaccination').filter(({ d }) => d.aic_code).length;
  if (codedVaccines)
    notes.push(
      `${codedVaccines} vaccini con l’AIC: le voci si importano con il nome del vaccino, il codice no (resta nell’esportazione)`,
    );
  // I numeri della storia ostetrica di ogni anamnesi (D310), per codice.
  const counts = new Map<string, Record<string, string>>();
  for (const r of rows('anamnesis_count')) {
    const id = text(r.entry_id);
    counts.set(id, { ...counts.get(id), [pregnancyCountField(text(r.code))]: text(r.value) });
  }

  const problems = of('problem').map(({ e, d }) => ({
    ...common(e),
    descrizione: text(d.description),
    codice: text(d.icd_code),
    // In ICD-10-IM con il codice ICD-9-CM scelto per le uscite (D311); il resto in ICD-9-CM.
    ...(d.icd_system === 'ICD-10-IM'
      ? { classificazione: 'ICD-10-IM', codiceIcd9: text(d.icd9_output_code) }
      : {}),
    // Tutti gli stati del problema (D313); uno sconosciuto resta vuoto e il rapporto lo dice.
    stato: keyOf(PROBLEM_STATUS_KIND, text(d.state)) ?? '',
    dal: day(d.onset_on),
    risoltoIl: day(d.resolved_on),
    quesitoAperto: yes(d.open_question),
    cronico: yes(d.chronic),
    categoria: keyOf(PROBLEM_CATEGORY_KIND, text(d.category)) ?? '',
  }));
  const allergies = of('allergy').map(({ e, d }) => ({
    ...common(e),
    sostanza: text(d.substance),
    reazione: text(d.reaction),
    daFarmaco: yes(d.drug_related),
    natura: keyOf(ALLERGY_KIND_DB, text(d.kind)) ?? '',
    agente: keyOf(ALLERGY_AGENT_DB, text(d.agent_category)) ?? '',
    codiceAgente: text(d.agent_code),
    criticita: keyOf(ALLERGY_CRITICALITY_DB, text(d.criticality)) ?? '',
    attiva: yes(d.active),
  }));
  const diary = of('diary').map(({ e, d }) => ({
    ...common(e),
    contatto: keyOf(CONTACT_KIND, text(d.contact_type)) ?? '',
    testo: text(d.text),
  }));
  const anamnesis = of('anamnesis').map(({ e, d }) => ({
    ...common(e),
    sezione: keyOf(ANAMNESIS_KIND, text(d.section)) ?? '',
    testo: text(d.text),
    parente: relativeByCode(text(d.relative_code))?.key ?? '',
    codice: text(d.icd_code),
    etaEsordio: text(d.onset_age),
    ...counts.get(text(e.id)),
  }));
  const lifestyle = of('risk_factor').map(({ e, d }) => ({
    ...common(e),
    fattore: text(d.factor),
    valore: text(d.value),
  }));
  const examination = of('examination').map(({ e, d }) => ({
    ...common(e),
    testo: text(d.text),
    scala: text(d.scale),
    punteggio: text(d.score),
  }));
  const motor = of('functional_status').map(({ e, d }) => ({
    ...common(e),
    capacita: MOTOR_CAPACITIES.find((m) => m.code === d.motor_capacity)?.key ?? '',
  }));
  const measures = of('measurement').map(({ e, d }) => ({
    ...common(e),
    parametro: MEASURES.find((m) => m.label === d.measure)?.key ?? '',
    valore: text(d.value),
    // L'unità scritta (D312): grammi e metri tornano come erano.
    unita: text(d.unit),
  }));
  const vaccinations = of('vaccination').map(({ e, d }) => ({
    ...common(e),
    vaccino: text(d.vaccine),
    lotto: text(d.lot),
    dose: text(d.dose_number),
    campagna: text(d.campaign),
    stagione: text(d.influenza_season),
    categoria: text(d.risk_category),
  }));
  const labs = of('lab_result').map(({ e, d }) => ({
    ...common(e),
    analita: text(d.analyte),
    valore: text(d.value),
    unita: text(d.unit),
    minimo: text(d.reference_low),
    massimo: text(d.reference_high),
    riferimento: text(d.reference_text),
    codicePrestazione: text(d.service_code),
    codiceLoinc: text(d.loinc_code),
  }));
  const prostheses = of('device').map(({ e, d }) => ({
    ...common(e),
    codiceCnd: text(d.cnd_code),
    descrizione: text(d.description),
    dal: day(d.supplied_on),
  }));
  const procedures = of('procedure').map(({ e, d }) => ({
    ...common(e),
    descrizione: text(d.description),
    codice: text(d.code),
    stato: keyOf(ACT_STATE_DB, text(d.state)) ?? '',
    al: day(d.ended_on),
    codiceDiagnosi: text(d.reason_code),
    diagnosi: text(d.reason_description),
    struttura: text(d.facility),
  }));
  const screenings = of('screening').map(({ e, d }) => ({
    ...common(e),
    programma: keyOf(SCREENING_PROGRAM_DB, text(d.program)) ?? '',
    test: keyOf(SCREENING_TEST_DB, text(d.test)) ?? '',
    nomeTest: text(d.test_name),
    esito: keyOf(SCREENING_RESULT_DB, text(d.result)) ?? '',
  }));
  const works = of('work').map(({ e, d }) => ({
    ...common(e),
    datore: text(d.employer),
    dal: day(d.started_on),
    al: day(d.ended_on),
    assicurato: keyOf(WORK_INSURED_KIND_DB, text(d.insured_kind)) ?? '',
    assicuratoAltro: text(d.insured_other),
    via: text(d.street),
    civico: text(d.street_number),
    cap: text(d.postal_code),
    comune: text(d.istat_code),
    settore: keyOf(WORK_SECTOR_DB, text(d.sector)) ?? '',
    sottosettore: text(d.subsector),
    mansione: text(d.task),
    esposizioni: text(d.exposures),
  }));
  const directives = of('advance_directive').map(({ e, d }) => ({
    ...common(e),
    atto: keyOf(ADVANCE_DIRECTIVE_ACT_DB, text(d.act)) ?? '',
    forma: keyOf(ADVANCE_DIRECTIVE_FORM_DB, text(d.form)) ?? '',
    reperibili: text(d.where_kept),
    fiduciarioCognome: text(d.fiduciary_last_name),
    fiduciarioNome: text(d.fiduciary_first_name),
    fiduciarioTelefono: text(d.fiduciary_phone),
    fiduciarioEmail: text(d.fiduciary_email),
    fiduciarioAccetta: yes(d.fiduciary_accepted),
  }));
  const consents = of('informed_consent').map(({ e, d }) => ({
    ...common(e),
    trattamento: text(d.treatment),
    esito: keyOf(INFORMED_CONSENT_OUTCOME_DB, text(d.outcome)) ?? '',
    modo: keyOf(INFORMED_CONSENT_MODE_DB, text(d.mode)) ?? '',
    espressoDa: text(d.expressed_by),
    rinunciaInformazioni: yes(d.information_waived),
  }));
  // Il consenso legato a una procedura: il legame non si importa da qui, come quello degli
  // interventi con le visite.
  const linkedConsents = of('informed_consent').filter(({ d }) =>
    text(d.procedure_entry_id),
  ).length;
  if (linkedConsents)
    notes.push(
      `${linkedConsents} consensi informati legati a un intervento o a una procedura: il legame non si importa da qui (resta nell’esportazione)`,
    );
  // I controlli della TAO: le dosi in una riga, dal giorno del controllo (D422).
  const anticoagulations = of('anticoagulation').map(({ e, d }) => ({
    ...common(e),
    farmaco: text(d.drug_name),
    inr: text(d.inr),
    fonteInr: keyOf(INR_SOURCE_DB, text(d.inr_source)) ?? '',
    intervalloDa: text(d.target_low),
    intervalloA: text(d.target_high),
    unitaDose: keyOf(ANTICOAGULANT_DOSE_UNIT_DB, text(d.dose_unit)) ?? '',
    dosi: anticoagulantDosesText(
      (Array.isArray(d.doses) ? d.doses.filter(isObject) : []).map((x) => ({ dose: text(x.dose) })),
    ),
    prossimoControllo: day(d.next_control_on),
  }));
  const linkedAnticoagulations = of('anticoagulation').filter(
    ({ d }) => text(d.therapy_id) || text(d.lab_result_entry_id),
  ).length;
  if (linkedAnticoagulations)
    notes.push(
      `${linkedAnticoagulations} controlli della TAO legati a una terapia o a un referto: il legame non si importa da qui (resta nell’esportazione)`,
    );
  // Le glicemie del paziente: i valori in una riga, come nella cartella stampata (D424). Un momento
  // o un'unità che non si riconosce resta scritto com'è: l'importazione lo ferma, non lo cambia.
  const glucoseDiaries = of('glucose_diary').map(({ e, d }) => ({
    ...common(e),
    fonte: keyOf(GLUCOSE_SOURCE_DB, text(d.source)) ?? '',
    glucometro: text(d.device),
    valori: glucoseReadingsText(
      (Array.isArray(d.readings) ? d.readings.filter(isObject) : []).map((x) => ({
        on: text(x.on),
        at: text(x.at) || null,
        moment: keyOf(GLUCOSE_MOMENT_DB, text(x.moment)) ?? (text(x.moment) as GlucoseMoment),
        value: text(x.value),
        unit: text(x.unit) as GlucoseUnit,
      })),
    ),
  }));
  const encounters = of('encounter').map(({ e, d }) => ({
    ...common(e),
    tipoIncontro: text(d.type_code),
    struttura: text(d.facility),
    al: day(d.ended_on),
    motivo: text(d.reason),
  }));

  const kinds = { chronic: 'cronica', as_needed: 'al_bisogno', cycle: 'ciclo' } as const;
  const states = { active: 'in_corso', ended: 'conclusa', suspended: 'sospesa' } as const;
  const therapies = rows('therapy').map((t) => ({
    codiceFiscale: cfOf.get(text(t.patient_id)) ?? '',
    farmaco: text(t.drug_name),
    aic: text(t.drug_aic),
    principioAttivo: text(t.active_ingredient),
    atc: text(t.atc),
    tipo: kinds[text(t.kind) as keyof typeof kinds] ?? '',
    inizio: day(t.start_on),
    fine: day(t.end_on),
    stato: states[text(t.status) as keyof typeof states] ?? '',
    motivoSospensione: text(t.suspended_reason),
    dose: text(t.dose),
    unitaDose: text(t.dose_unit),
    frequenza: text(t.frequency),
    momento: text(t.time_of_day),
    via: text(t.route),
    unitaAlGiorno: text(t.units_per_day),
    confezioni: text(t.packs_per_prescription),
    esenzioneAbituale: text(t.habitual_exemption_code),
    notaAifa: text(t.aifa_note),
    istruzioni: text(t.patient_instructions),
    riservata: yes(t.reserved),
    importante: yes(t.important),
    nonSostituibile: yes(t.not_substitutable),
    motivoNonSostituibile: text(t.not_substitutable_reason),
    codiceMotivazioneNonSostituibile: text(t.not_substitutable_code),
    idOrigine: text(t.id),
  }));

  // Ricette: quelle passate di altri programmi, e le nostre inviate o stampate, riga per riga.
  const medico = isObject(doc.medico) ? doc.medico : {};
  const lines = rows('prescription_line');
  const sent = rows('prescription').filter((p) => p.status === 'sent' || p.status === 'paper');
  const past = [
    ...rows('historical_prescription')
      .filter((h) => !h.annulled_at)
      .map((h) => ({
        codiceFiscale: cfOf.get(text(h.patient_id)) ?? '',
        data: day(h.prescribed_on),
        tipo: text(h.kind),
        farmaco: text(h.drug_name),
        aic: text(h.drug_aic),
        principioAttivo: text(h.active_ingredient),
        atc: text(h.atc_code),
        quantita: text(h.quantity),
        posologia: text(h.posology_text),
        codicePrestazione: text(h.service_code),
        descrizionePrestazione: text(h.service_description),
        nre: text(h.nre),
        prescrittore: text(h.prescriber_name),
        note: text(h.notes),
        idOrigine: text(h.id),
      })),
    ...sent
      .filter((p) => p.kind !== 'devices')
      .flatMap((p) =>
        lines
          .filter((l) => l.prescription_id === p.id)
          .map((l) => ({
            codiceFiscale: cfOf.get(text(p.patient_id)) ?? '',
            data: day(p.sent_at ?? p.paper_printed_at),
            tipo: p.kind === 'specialist_ssn' ? 'prestazione' : 'farmaco',
            farmaco: text(l.drug_name),
            aic: text(l.drug_aic),
            principioAttivo: text(l.active_ingredient),
            atc: '',
            quantita: text(l.quantity),
            posologia: text(l.posology_text),
            codicePrestazione: text(l.service_code),
            descrizionePrestazione: text(l.service_description),
            nre: text(p.nre),
            prescrittore: p.signed_by === medico.id ? text(medico.nome) : '',
            note: '',
            idOrigine: text(l.id),
          })),
      ),
  ];
  // Prestazioni aggiuntive (D364): quelle partite con una distinta, in partenza o già rendicontate
  // con un altro programma entrano come già inviate, e restano fuori dalle distinte di qui.
  const services = rows('ppip_record')
    .filter((r) => r.status === 'active')
    .map((r) => ({
      codiceFiscale: cfOf.get(text(r.patient_id)) ?? '',
      data: day(r.performed_on),
      codice: text(r.code),
      quantita: text(r.quantity),
      luogo: r.place === 'home' ? 'domicilio' : 'studio',
      autorizzazione: text(r.authorization_ref),
      note: text(r.notes),
      giaInviata: yes(!!r.report_id || !!r.sending_since || r.reported_elsewhere === true),
      idOrigine: text(r.id),
    }));
  const devices = sent.filter((p) => p.kind === 'devices').length;
  if (devices) notes.push(`${devices} prescrizioni di presidi: non si importano da qui`);
  for (const t of [
    'therapeutic_plan',
    'consent',
    'delegation',
    'patient_choice',
    'supply_prescription',
    'appointment',
    'sick_leave_certificate',
    'pss_document',
    // La nota del paziente (D315).
    'patient_note',
    // Genitori, tutori e familiari (D316).
    'patient_relative',
    // Certificati di infortunio (D318).
    'work_injury_certificate',
    // Certificati di malattia professionale (D320).
    'occupational_disease_certificate',
    // Segnalazioni delle malattie infettive (D426).
    'infectious_disease_report',
    // Certificati medici introduttivi (D427).
    'disability_certificate',
    // Certificati medici mod. SS3 (D428).
    'ss3_certificate',
    // Schede di morte dell'ISTAT (D430).
    'death_certificate',
  ])
    if (rows(t).length)
      notes.push(`Tabella «${t}» (${rows(t).length} righe): non si importa ancora da qui`);

  const built = [
    destinationTable('Pazienti', 'pazienti', patients),
    destinationTable('Esenzioni', 'esenzioni', exemptions),
    destinationTable('Problemi e diagnosi', 'problemi', problems),
    destinationTable('Allergie e reazioni avverse', 'allergie', allergies),
    destinationTable('Diario clinico', 'diario', diary),
    destinationTable('Anamnesi', 'anamnesi', anamnesis),
    destinationTable('Stili di vita', 'stili_di_vita', lifestyle),
    destinationTable('Esame obiettivo', 'esame_obiettivo', examination),
    destinationTable('Capacità motoria', 'capacita_motoria', motor),
    destinationTable('Parametri', 'parametri', measures),
    destinationTable('Vaccinazioni', 'vaccinazioni', vaccinations),
    destinationTable('Esami di laboratorio', 'esami_laboratorio', labs),
    destinationTable('Terapie', 'terapie', therapies),
    destinationTable('Ricette passate', 'ricette_passate', past),
    destinationTable('Protesi, impianti e ausili', 'protesi', prostheses),
    destinationTable('Interventi e procedure', 'interventi', procedures),
    destinationTable('Visite e ricoveri', 'visite_ricoveri', encounters),
    destinationTable('Screening oncologici', 'screening', screenings),
    destinationTable('Lavoro ed esposizioni', 'lavoro', works),
    destinationTable('Disposizioni anticipate di trattamento (DAT)', 'dat', directives),
    destinationTable('Consenso informato', 'consenso_informato', consents),
    destinationTable('Terapia anticoagulante orale (TAO)', 'tao', anticoagulations),
    destinationTable('Glicemie del paziente', 'glicemie', glucoseDiaries),
    destinationTable('Prestazioni aggiuntive', 'prestazioni_aggiuntive', services),
  ].flatMap((x) => (x ? [x] : []));
  if (!built.length) throw new FileRejected('L’esportazione non contiene dati da importare.');
  return {
    tables: built.map((b) => b.table),
    mapping: { parti: built.map((b) => b.part) },
    notes,
    attachments,
  };
}
