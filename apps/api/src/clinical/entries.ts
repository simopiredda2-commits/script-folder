import {
  ALLERGY_AGENT_DB,
  ALLERGY_AGENTS,
  ALLERGY_CRITICALITIES,
  ALLERGY_CRITICALITY_DB,
  ALLERGY_KIND_DB,
  ALLERGY_KINDS,
  ANAMNESIS_KIND,
  ANAMNESIS_SECTIONS,
  AIC_PATTERN,
  ATC_PATTERN,
  CONTACT_KIND,
  CONTACT_TYPES,
  ENTRY_KIND,
  ENTRY_TYPES,
  DIAGNOSIS_CLASSIFICATIONS,
  ICD10IM_DIAGNOSIS_PATTERN,
  ICD9_DIAGNOSIS_PATTERN,
  LAB_RESULTS_MAX,
  MEASURE_KEYS,
  MOTOR_CAPACITIES,
  MOTOR_CAPACITY_KEYS,
  PROBLEM_CATEGORIES,
  PROBLEM_CATEGORY_KIND,
  PROBLEM_STATUS_KEYS,
  PROBLEM_STATUS_KIND,
  problemStatusFromKind,
  type ProblemStatus,
  RELATIVE_KEYS,
  SMOKING_STATUS_LABELS,
  SMOKING_STATUSES,
  VACCINE_DOSE_MAX,
  checkLabReference,
  checkProblemDates,
  entryTypeOf,
  isSmokingFactor,
  keyOf,
  measureByKey,
  motorCapacityByKey,
  parseMeasureValue,
  type MeasureLimits,
  relativeByCode,
  relativeByKey,
  type EntryType,
  ACT_STATE_DB,
  ACT_STATES,
  CARE_PLAN_ACTIVITIES,
  CARE_PLAN_ACTIVITY_DB,
  ORGAN_DONATION_CHOICES,
  ORGAN_DONATION_DB,
  PROCEDURE_STATES,
  checkActEnd,
  checkPeriod,
  checkPregnancyCounts,
  PREGNANCY_COUNTS,
  INSURED_KINDS,
  SCREENING_PROGRAMS,
  SCREENING_PROGRAM_DB,
  SCREENING_RESULTS,
  SCREENING_RESULT_DB,
  SCREENING_TESTS,
  SCREENING_TEST_DB,
  WORK_INJURY_LIMITS,
  WORK_INJURY_PATTERNS,
  WORK_INSURED_KIND_DB,
  WORK_SECTOR_DB,
  WORK_SECTORS,
  checkScreening,
  ADVANCE_DIRECTIVE_ACT_DB,
  ADVANCE_DIRECTIVE_ACTS,
  ADVANCE_DIRECTIVE_FORM_DB,
  ADVANCE_DIRECTIVE_FORMS,
  INFORMED_CONSENT_MODE_DB,
  INFORMED_CONSENT_MODES,
  INFORMED_CONSENT_OUTCOME_DB,
  INFORMED_CONSENT_OUTCOMES,
  checkAdvanceDirective,
  checkAdvanceDirectiveAge,
  ANTICOAGULANT_DOSE_MAX,
  ANTICOAGULANT_DOSE_UNIT_DB,
  ANTICOAGULANT_DOSE_UNITS,
  INR_SOURCE_DB,
  INR_SOURCES,
  checkAnticoagulation,
  isInrResult,
  parseInr,
  GLUCOSE_DEVICE_MAX,
  GLUCOSE_MAX_READINGS,
  GLUCOSE_MOMENT_DB,
  GLUCOSE_MOMENTS,
  GLUCOSE_SOURCE_DB,
  GLUCOSE_SOURCES,
  GLUCOSE_UNITS,
  checkGlucoseDiary,
  parseGlucose,
  sortGlucoseReadings,
  type GlucoseReading,
} from '@mmg/domain';
import {
  FSE_DICTIONARIES,
  fseDictionaryEntry,
  icd9Procedures,
  loincEntry,
  ucumUnit,
  type DictionaryEntry,
} from '@mmg/integrations';
import { INFLUENZA_SEASON } from '@mmg/reference';
import { and, asc, desc, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/client';
import {
  allergyDetail,
  anamnesisCount,
  anamnesisDetail,
  appUser,
  carePlanDetail,
  clinicalEntry,
  deviceDetail,
  diaryDetail,
  homeVisitDetail,
  diseaseNetworkDetail,
  encounterDetail,
  examinationDetail,
  functionalStatusDetail,
  labResultDetail,
  measurementDetail,
  organDonationDetail,
  problemDetail,
  procedureDetail,
  riskFactorDetail,
  screeningDetail,
  vaccinationDetail,
  workDetail,
  advanceDirectiveDetail,
  attachment,
  informedConsentDetail,
  anticoagulationDetail,
  glucoseDiaryDetail,
  patient,
  therapy,
} from '../db/schema';
import type { Tx } from '../db/tx';
import { fileBody } from './followup';
import { insertHomeVisit } from '../home-care/record';
import { insertVaccination } from '../influenza/record';
import { homeVisitView, type HomeVisitView } from '../home-care/visits';
import { HttpError } from '../http/errors';
import { checkedScaleForm } from './scales';

const isoDate = z.iso.date();
/** Il giorno di un istante nel fuso dello studio. */
const studioDay = (at: Date) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(at);
const longText = (max: number) => z.string().trim().min(1).max(max);
/** Quanti problemi si collegano a una voce, al massimo (D315): un limite tecnico. */
export const PROBLEM_LINKS_MAX = 20;
const optionalText = (max: number) => z.string().trim().max(max).optional();

/** Campi comuni a ogni voce: data, note, riservata, oscurata, promemoria. */
const common = {
  data: isoDate,
  note: optionalText(2000),
  /** Visibile solo al medico. */
  riservata: z.boolean().optional(),
  /** Oscurata su richiesta del paziente: non esce verso il Fascicolo né verso i colleghi. */
  oscurata: z.boolean().optional(),
  /** Promemoria collegato alla voce, tra le scadenze della cartella. */
  promemoria: isoDate.optional(),
  /** I problemi del paziente a cui la voce si riferisce (D315): non per i problemi. */
  problemi: z.array(z.uuid()).max(PROBLEM_LINKS_MAX).optional(),
};

const problem = z
  .object({
    tipo: z.literal('problema'),
    ...common,
    descrizione: longText(300),
    /**
     * Il codice nella classificazione scelta: ICD-9-CM 2007, nel formato dello schema del Sistema
     * TS (codiceDiagnosi), o ICD-10-IM (D311).
     */
    codice: z.string().trim().toUpperCase().max(10).optional(),
    /** ICD-9-CM o ICD-10-IM (D311); per gli organi mancanti vale il loro dizionario. */
    classificazione: z.enum(DIAGNOSIS_CLASSIFICATIONS).default('ICD-9-CM'),
    /**
     * Con ICD-10-IM: il codice ICD-9-CM che il medico sceglie per Profilo, SIAP e certificati, che
     * lo vogliono ancora (D311).
     */
    codiceIcd9: z.string().trim().toUpperCase().max(10).optional(),
    /** Stato del problema (D313): attivo, sospetto, ricorrente, intermittente, non attivo, risolto. */
    stato: z.enum(PROBLEM_STATUS_KEYS).default('attivo'),
    dal: isoDate.optional(),
    risoltoIl: isoDate.optional(),
    quesitoAperto: z.boolean().optional(),
    /** Patologia cronica: entra nel Profilo Sanitario Sintetico. */
    cronico: z.boolean().optional(),
    /** Organo mancante, trapianto, malformazione: dati obbligatori del Profilo. */
    categoria: z.enum(PROBLEM_CATEGORIES).default('diagnosi'),
  })
  .strict();

const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Ora: si scrive HH:MM');

/** L'accesso a domicilio della nota (D353): solo con il contatto «a domicilio». */
const homeVisitBody = z
  .object({
    inizio: clockTime,
    fine: clockTime,
    /** Codice del tipo di assistenza (ADI, ADP…); vuoto per una visita fuori dai programmi. */
    assistenza: z.string().trim().min(1).max(20).nullable().optional(),
    voci: z.array(z.string().trim().min(1).max(30)).max(10).optional(),
  })
  .strict();

const diary = z
  .object({
    tipo: z.literal('diario'),
    ...common,
    contatto: z.enum(CONTACT_TYPES),
    testo: longText(10000),
    accesso: homeVisitBody.optional(),
  })
  .strict();

const measure = z
  .object({
    tipo: z.literal('misura'),
    ...common,
    parametro: z.enum(MEASURE_KEYS),
    valore: z.string().max(20),
    /** L'unità fra quelle del parametro (D312); senza, la principale. */
    unita: z.string().trim().max(20).optional(),
  })
  .strict();

const anamnesis = z
  .object({
    tipo: z.literal('anamnesi'),
    ...common,
    sezione: z.enum(ANAMNESIS_SECTIONS),
    testo: longText(5000),
    /** Solo per l'anamnesi familiare: parente, patologia in ICD-9-CM, età all'esordio. */
    parente: z.enum(RELATIVE_KEYS).optional(),
    codice: z.string().trim().toUpperCase().max(10).optional(),
    etaEsordio: z.number().int().min(0).max(130).optional(),
    /**
     * Solo per «Gravidanze e parto»: i numeri della storia ostetrica, per codice LOINC del value
     * set della guida (D310). I controlli sono in `checkPregnancyCounts`.
     */
    conteggi: z.record(z.string().max(10), z.number()).optional(),
  })
  .strict();

const allergy = z
  .object({
    tipo: z.literal('allergia'),
    ...common,
    sostanza: longText(200),
    reazione: optionalText(500),
    daFarmaco: z.boolean().optional(),
    /** Per il Profilo: allergia o intolleranza, agente, codice dell'agente, criticità. */
    natura: z.enum(ALLERGY_KINDS).default('allergia'),
    agente: z.enum(ALLERGY_AGENTS).optional(),
    codiceAgente: z.string().trim().toUpperCase().max(20).optional(),
    criticita: z.enum(ALLERGY_CRITICALITIES).optional(),
  })
  .strict();

const motorCapacity = z
  .object({
    tipo: z.literal('capacita_motoria'),
    ...common,
    capacita: z.enum(MOTOR_CAPACITY_KEYS),
  })
  .strict();

const lifestyle = z
  .object({
    tipo: z.literal('stile_di_vita'),
    ...common,
    fattore: longText(100),
    /** Com'è, in parole; per il fumo basta il valore codificato. */
    valore: optionalText(300),
    /** Per il fumo, il valore codificato del SIAP: sì, no, non noto (D284). */
    fumo: z.enum(SMOKING_STATUSES).optional(),
  })
  .strict();

const SCALE_KEY = z
  .string()
  .regex(/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/)
  .max(60);

const examination = z
  .object({
    tipo: z.literal('esame_obiettivo'),
    ...common,
    /** Il testo; con una scala del catalogo lo scrive il servizio dalle risposte. */
    testo: optionalText(5000),
    /** Nome della scheda o della scala di valutazione (es. le schede UVG). */
    scala: optionalText(100),
    /** Il punteggio; con una scala del catalogo è il totale scritto dal medico. */
    punteggio: optionalText(50),
    /**
     * Una scala del catalogo compilata dal medico (D383, D390): le risposte voce per voce. Il
     * totale è `punteggio`, scritto dal medico; le osservazioni vanno nelle note della voce.
     */
    modulo: z
      .object({
        chiave: SCALE_KEY,
        versione: SCALE_KEY,
        risposte: z
          .record(SCALE_KEY, SCALE_KEY)
          .refine((r) => Object.keys(r).length <= 100, 'Troppe risposte'),
      })
      .strict()
      .optional(),
  })
  .strict()
  .refine((e) => (e.modulo ? !e.testo && !e.scala : !!e.testo), {
    message:
      'Esame obiettivo: scrivi il testo; con una scala del catalogo il testo e il nome li scrive il programma',
    path: ['testo'],
  });

/**
 * Vaccinazione (tappa 15): vaccino, lotto, numero della dose, campagna; la data è quella della
 * somministrazione. Il vaccino si sceglie dalla banca dati dei farmaci (D310): con l'AIC il servizio
 * scrive il nome e l'ATC, che deve essere di un vaccino (J07). Senza AIC resta un nome libero, come
 * per le vaccinazioni di prima. Il promemoria serve per la dose successiva.
 */
const vaccination = z
  .object({
    tipo: z.literal('vaccinazione'),
    ...common,
    vaccino: longText(200),
    lotto: optionalText(50),
    dose: z.number().int().min(1).max(VACCINE_DOSE_MAX).optional(),
    campagna: optionalText(200),
    aic: z.string().trim().regex(AIC_PATTERN).optional(),
    /** Scritto dal servizio, dalla banca dati: non dall'interfaccia. */
    atc: z.string().trim().toUpperCase().max(10).optional(),
    /** Stagione antinfluenzale e categoria del catalogo, per l'elenco dei vaccinati (D354). */
    stagione: INFLUENZA_SEASON.optional(),
    categoria: z
      .string()
      .trim()
      .toUpperCase()
      .max(40)
      .regex(/^[A-Z][A-Z0-9-]*$/)
      .optional(),
  })
  .strict();

/** I campi di un risultato di laboratorio, uguali da soli e dentro un referto con più esami. */
export const labFields = {
  esame: longText(200),
  /** Il valore come lo scrive il referto: un numero o un testo («negativo», «assente»). */
  valore: longText(100),
  unita: optionalText(30),
  /** Intervallo di riferimento: minimo e massimo, oppure il testo stampato sul referto. */
  minimo: optionalText(20),
  massimo: optionalText(20),
  intervallo: optionalText(200),
  /** Codice della prestazione nel catalogo regionale, se il referto lo riporta. */
  codicePrestazione: z.string().trim().toUpperCase().max(40).optional(),
  /** L'esame nel dizionario LOINC del Ministero (D310), se il medico lo sceglie. */
  codiceLoinc: z.string().trim().toUpperCase().max(12).optional(),
};

/** Risultato di un esame di laboratorio, con la data del referto (tappa 15). */
const labResult = z
  .object({ tipo: z.literal('esame_laboratorio'), ...common, ...labFields })
  .strict();

/* Le sezioni del Profilo che mancavano al caso 476 (D309) ---------------------------------- */

const code = (max: number) => z.string().trim().toUpperCase().max(max);

/**
 * Protesi, impianto o ausilio: il codice CND dal dizionario del Ministero, il testo del medico, la
 * data di impianto o di fornitura se si sa. La data della voce è quella in cui si registra.
 */
const device = z
  .object({
    tipo: z.literal('dispositivo'),
    ...common,
    codiceCnd: code(20).min(1),
    descrizione: optionalText(500),
    dal: isoDate.optional(),
  })
  .strict();

/** Visita o ricovero già avvenuti: la data della voce è l'inizio, `al` la fine se è più tardi. */
const encounter = z
  .object({
    tipo: z.literal('ricovero'),
    ...common,
    tipoIncontro: code(10).min(1),
    struttura: optionalText(200),
    al: isoDate.optional(),
    motivo: optionalText(500),
  })
  .strict();

/**
 * Intervento o procedura: la data della voce è l'inizio. Il codice ICD-9-CM della procedura e la
 * diagnosi che l'ha motivata, se il medico li sceglie; la visita o il ricovero in cui è avvenuta.
 */
const procedure = z
  .object({
    tipo: z.literal('procedura'),
    ...common,
    descrizione: longText(300),
    codice: z.string().trim().max(10).optional(),
    stato: z.enum(PROCEDURE_STATES).default('conclusa'),
    al: isoDate.optional(),
    codiceDiagnosi: code(10).optional(),
    diagnosi: optionalText(300),
    ricovero: z.uuid().optional(),
    struttura: optionalText(200),
  })
  .strict();

/**
 * Attività del piano di cura, ancora da fare. La data della voce è quella in cui si registra;
 * `dal` e `al` sono quando è prevista. Il codice: l'AIC del farmaco o del vaccino (ATC e nome dalla
 * banca dati, scritti dal servizio), il tipo di visita o di ricovero, la procedura ICD-9-CM.
 */
const carePlan = z
  .object({
    tipo: z.literal('piano_di_cura'),
    ...common,
    attivita: z.enum(CARE_PLAN_ACTIVITIES),
    descrizione: longText(300),
    codice: code(20).optional(),
    dal: isoDate,
    al: isoDate.optional(),
    /** Scritti dal servizio per i farmaci, dalla banca dati: non dall'interfaccia. */
    atc: code(10).optional(),
    nomeCodice: optionalText(300),
  })
  .strict();

/** Dichiarazione sulla donazione degli organi: la data della voce è quella della dichiarazione. */
const organDonation = z
  .object({
    tipo: z.literal('donazione_organi'),
    ...common,
    scelta: z.enum(ORGAN_DONATION_CHOICES),
    dove: optionalText(200),
  })
  .strict();

/**
 * Rete di patologia: il nome, e il codice se la rete è nel catalogo del pacchetto della regione;
 * dal (se si sa), stato, al.
 */
const diseaseNetwork = z
  .object({
    tipo: z.literal('rete_di_patologia'),
    ...common,
    rete: longText(200),
    codiceRete: z.string().trim().max(64).optional(),
    sistemaRete: z.string().trim().max(64).optional(),
    dal: isoDate.optional(),
    stato: z.enum(ACT_STATES).default('in_corso'),
    al: isoDate.optional(),
  })
  .strict();

/* Dati nuovi fuori dal dispositivo medico (D385, D420) ------------------------------------ */

/**
 * Screening oncologico fatto: la data della voce è quella del test. L'esito si scrive quando c'è
 * il referto; per l'approfondimento, il nome dell'esame.
 */
const screening = z
  .object({
    tipo: z.literal('screening'),
    ...common,
    programma: z.enum(SCREENING_PROGRAMS),
    test: z.enum(SCREENING_TESTS),
    nomeTest: optionalText(200),
    esito: z.enum(SCREENING_RESULTS).optional(),
  })
  .strict();

/**
 * Un'attività lavorativa del paziente: la data della voce è quella in cui si registra; dal e al
 * sono il periodo. I limiti dei testi sono quelli del certificato di infortunio dell'INAIL, che
 * le bozze dei certificati ricevono dalla cartella.
 */
const work = z
  .object({
    tipo: z.literal('lavoro'),
    ...common,
    datore: longText(WORK_INJURY_LIMITS.employer),
    dal: isoDate.optional(),
    al: isoDate.optional(),
    assicurato: z.enum(INSURED_KINDS),
    assicuratoAltro: optionalText(100),
    via: optionalText(WORK_INJURY_LIMITS.street),
    civico: z.string().trim().regex(WORK_INJURY_PATTERNS.houseNumber).optional(),
    cap: z.string().trim().regex(WORK_INJURY_PATTERNS.postalCode).optional(),
    /** Comune della sede: codice ISTAT delle tabelle dell'INAIL. */
    comune: z.string().trim().regex(WORK_INJURY_PATTERNS.istat).optional(),
    settore: z.enum(WORK_SECTORS).optional(),
    sottosettore: optionalText(200),
    mansione: optionalText(WORK_INJURY_LIMITS.task),
    esposizioni: optionalText(1000),
  })
  .strict();

/* Volontà del paziente e consenso informato (D385, D421) ---------------------------------- */

/**
 * DAT (L. 219/2017, art. 4): la data della voce è quella delle DAT, o della revoca. La copia, se
 * il paziente la dà, si allega alla voce (PDF, JPEG o PNG).
 */
const advanceDirective = z
  .object({
    tipo: z.literal('dat'),
    ...common,
    atto: z.enum(ADVANCE_DIRECTIVE_ACTS),
    forma: z.enum(ADVANCE_DIRECTIVE_FORMS),
    /** Dove si trovano (c. 7): comune, notaio, struttura, banca dati nazionale. */
    reperibili: optionalText(300),
    fiduciarioCognome: optionalText(100),
    fiduciarioNome: optionalText(100),
    fiduciarioTelefono: optionalText(40),
    fiduciarioEmail: z.email().max(200).optional(),
    fiduciarioAccetta: z.boolean().optional(),
    copia: fileBody.optional(),
  })
  .strict();

/**
 * Consenso informato a un accertamento o a un trattamento (L. 219/2017, art. 1, c. 3–5): la data
 * della voce è quella in cui il paziente lo esprime. Il documento firmato si allega alla voce.
 */
const informedConsent = z
  .object({
    tipo: z.literal('consenso_informato'),
    ...common,
    trattamento: longText(300),
    esito: z.enum(INFORMED_CONSENT_OUTCOMES),
    modo: z.enum(INFORMED_CONSENT_MODES),
    /** Chi l'ha espresso, se non il paziente. */
    espressoDa: optionalText(200),
    rinunciaInformazioni: z.boolean().optional(),
    /** La procedura della cartella a cui si riferisce. */
    procedura: z.uuid().optional(),
    documento: fileBody.optional(),
  })
  .strict();

/* Diario della terapia anticoagulante orale (D385, D422) ---------------------------------- */

/**
 * Un controllo della TAO: la data della voce è quella del controllo; l'INR con da dove viene; le
 * dosi di ogni giorno fino al prossimo controllo e il prossimo controllo, scritti dal medico: il
 * programma non propone la dose (regola 3). Le indicazioni per il paziente sono le note.
 */
const anticoagulation = z
  .object({
    tipo: z.literal('tao'),
    ...common,
    /** La terapia del paziente; senza, il nome del farmaco. */
    terapia: z.uuid().optional(),
    farmaco: optionalText(200),
    inr: z.string().trim().max(10),
    fonteInr: z.enum(INR_SOURCES),
    /** L'esame del referto da cui viene l'INR. */
    esame: z.uuid().optional(),
    intervalloDa: z.string().trim().max(10).optional(),
    intervalloA: z.string().trim().max(10).optional(),
    unitaDose: z.enum(ANTICOAGULANT_DOSE_UNITS),
    // Il limite dei giorni lo controlla checkAnticoagulation, con il suo messaggio: qui un tetto.
    dosi: z
      .array(
        z.object({ giorno: isoDate, dose: z.string().trim().max(ANTICOAGULANT_DOSE_MAX) }).strict(),
      )
      .max(366),
    prossimoControllo: isoDate,
  })
  .strict();

/* Glicemie del glucometro del paziente (D385, D424) ----------------------------------------- */

/**
 * Un gruppo di glicemie che il paziente porta: la data della voce è quella in cui il medico le
 * registra; ogni valore con il giorno, l'ora o il momento della giornata, il valore e l'unità; da
 * dove vengono e il glucometro, se il medico lo scrive. Solo controlli di forma: il programma non
 * giudica i valori (regola 3).
 */
const glucoseDiary = z
  .object({
    tipo: z.literal('glicemie'),
    ...common,
    fonte: z.enum(GLUCOSE_SOURCES),
    glucometro: optionalText(GLUCOSE_DEVICE_MAX),
    // Il limite dei valori lo controlla checkGlucoseDiary, con il suo messaggio: qui un tetto.
    valori: z
      .array(
        z
          .object({
            giorno: isoDate,
            ora: z.string().trim().max(5).nullable().optional(),
            momento: z.enum(GLUCOSE_MOMENTS),
            valore: z.string().trim().max(10),
            unita: z.enum(GLUCOSE_UNITS),
          })
          .strict(),
      )
      .max(2 * GLUCOSE_MAX_READINGS),
  })
  .strict();
type GlucoseDiaryBody = z.infer<typeof glucoseDiary>;

/** I valori della voce come li legge il dominio. */
const glucoseReadingsOf = (e: GlucoseDiaryBody): GlucoseReading[] =>
  e.valori.map((v) => ({
    on: v.giorno,
    at: v.ora || null,
    moment: v.momento,
    value: v.valore,
    unit: v.unita,
  }));

export const newEntryBody = z.discriminatedUnion('tipo', [
  problem,
  diary,
  measure,
  anamnesis,
  allergy,
  lifestyle,
  examination,
  motorCapacity,
  vaccination,
  labResult,
  device,
  encounter,
  procedure,
  carePlan,
  organDonation,
  diseaseNetwork,
  screening,
  work,
  advanceDirective,
  informedConsent,
  anticoagulation,
  glucoseDiary,
]);
export type NewEntry = z.infer<typeof newEntryBody>;

/**
 * Più risultati dello stesso referto insieme: una voce per esame, scritte in una transazione
 * sola (come i parametri della stessa visita, D112): un risultato sbagliato li ferma tutti.
 */
export const newLabResultsBody = z
  .object({
    data: isoDate,
    note: optionalText(2000),
    riservata: z.boolean().optional(),
    oscurata: z.boolean().optional(),
    problemi: common.problemi,
    risultati: z.array(z.object(labFields).strict()).min(1).max(LAB_RESULTS_MAX),
    /** Il laboratorio, come è scritto sul referto (D370). */
    laboratorio: optionalText(200),
    /**
     * Il file del referto letto nel browser (D370): si allega a una voce «referto» con la data, la
     * riservatezza e l'oscuramento degli esami, nella stessa transazione.
     */
    referto: fileBody.optional(),
  })
  .strict();

/** Le voci di un referto con più esami, una per risultato, pronte per `entryIssues`. */
export function labResultEntries(body: z.infer<typeof newLabResultsBody>): NewEntry[] {
  return body.risultati.map((r) => ({
    tipo: 'esame_laboratorio' as const,
    data: body.data,
    note: body.note,
    riservata: body.riservata,
    oscurata: body.oscurata,
    problemi: body.problemi,
    ...r,
  }));
}

/** Più parametri della stessa visita insieme: pressione, peso, altezza e gli altri. */
export const newMeasurementsBody = z
  .object({
    data: isoDate,
    note: optionalText(2000),
    riservata: z.boolean().optional(),
    problemi: common.problemi,
    misure: z
      .array(
        z
          .object({
            parametro: z.enum(MEASURE_KEYS),
            valore: z.string().max(20),
            unita: z.string().trim().max(20).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(MEASURE_KEYS.length)
      .refine((m) => new Set(m.map((x) => x.parametro)).size === m.length, {
        message: 'Ogni parametro una volta sola',
      }),
  })
  .strict();

export const entryPatchBody = z
  .object({
    riservata: z.boolean().optional(),
    oscurata: z.boolean().optional(),
    /** La data del promemoria, o vuota per toglierlo: una data nuova lo riapre (D314). */
    promemoria: isoDate.nullable().optional(),
    /** Promemoria fatto, o di nuovo da fare: esce dallo scadenzario di Oggi o ci torna (D314). */
    promemoriaFatto: z.boolean().optional(),
    stato: z.enum(PROBLEM_STATUS_KEYS).optional(),
    risoltoIl: isoDate.nullable().optional(),
    quesitoAperto: z.boolean().optional(),
    /** Problema cronico o no (per il Profilo Sanitario Sintetico). */
    cronico: z.boolean().optional(),
    /** Allergia ancora attiva o no. */
    allergiaAttiva: z.boolean().optional(),
    /** Attività del piano di cura fatta: esce dal piano (D309). */
    fattaIl: isoDate.nullable().optional(),
    /** Rete di patologia: stato dell'appartenenza e fine (D309). */
    statoRete: z.enum(ACT_STATES).optional(),
    reteAl: isoDate.nullable().optional(),
    /** I problemi collegati, tutti: quelli che mancano si staccano (D315). */
    problemi: common.problemi,
  })
  .strict()
  .refine((p) => Object.keys(p).length > 0, { message: 'Nessun campo da modificare' })
  .refine((p) => p.promemoria === undefined || p.promemoriaFatto === undefined, {
    message: 'Promemoria: o una data nuova o «fatto», non tutte e due',
  });

export const annulBody = z.object({ motivo: longText(500) }).strict();

export const listQuery = z
  .object({
    tipo: z.enum(ENTRY_TYPES).optional(),
    /** Anche le voci annullate, con il motivo. */
    annullate: z.enum(['si', 'no']).default('si'),
  })
  .strict();

/**
 * Errori formali di una voce nuova, in italiano; vuoto se va bene. Le voci importate da altri
 * programmi non hanno il fumo codificato (D284): per loro resta facoltativo.
 */
export function entryIssues(
  e: NewEntry,
  today: string,
  opts: {
    smokingCode: 'required' | 'optional';
    /** I limiti dei parametri scritti dallo studio (D312), per chiave. */
    measureLimits?: Partial<Record<string, MeasureLimits>>;
  } = { smokingCode: 'required' },
): string[] {
  const out: string[] = [];
  if (e.data > today) out.push('Data della voce: è nel futuro');
  if (e.promemoria && e.promemoria < e.data)
    out.push('Promemoria: la data viene prima di quella della voce');
  if (e.tipo === 'vaccinazione' && e.categoria && !e.stagione)
    out.push('Vaccinazione: la categoria va con la stagione antinfluenzale');
  if (e.tipo === 'diario' && e.accesso) {
    if (e.contatto !== 'domicilio')
      out.push('Accesso a domicilio: va con il contatto «A domicilio»');
    if (e.accesso.fine <= e.accesso.inizio)
      out.push('Accesso a domicilio: l’ora di fine viene dopo l’ora di inizio');
  }
  // I problemi si collegano alle voci che li riguardano, non fra loro (D315).
  if (e.tipo === 'problema' && e.problemi?.length)
    out.push('Problemi collegati: un problema non si collega ad altri problemi');
  if (e.tipo === 'problema') {
    if (e.categoria === 'organo_mancante') {
      if (!e.codice) out.push('Organo mancante: scegli il codice dall’elenco ufficiale');
      else if (!fseDictionaryEntry(FSE_DICTIONARIES.missingOrgans, e.codice))
        out.push('Organo mancante: il codice non è nell’elenco ufficiale «Organi mancanti»');
    } else if (e.classificazione === 'ICD-10-IM') {
      if (e.codice && !ICD10IM_DIAGNOSIS_PATTERN.test(e.codice))
        out.push('Codice: non è nel formato ICD-10-IM (es. I10, E11.9)');
      if (e.codiceIcd9 && !ICD9_DIAGNOSIS_PATTERN.test(e.codiceIcd9))
        out.push(
          'Codice ICD-9-CM per il Profilo e i certificati: non è nel formato ICD-9-CM (es. 401.9, 250.00, V17.3)',
        );
      if (e.codiceIcd9 && !e.codice)
        out.push('Codice ICD-9-CM per il Profilo e i certificati: serve anche il codice ICD-10-IM');
    } else if (e.codice && !ICD9_DIAGNOSIS_PATTERN.test(e.codice))
      out.push('Codice: non è nel formato ICD-9-CM (es. 401.9, 250.00, V17.3)');
    // Il codice ICD-9-CM per le uscite serve solo a chi codifica in ICD-10-IM (D311).
    if (e.codiceIcd9 && (e.classificazione !== 'ICD-10-IM' || e.categoria === 'organo_mancante'))
      out.push('Il codice ICD-9-CM per il Profilo e i certificati vale solo con ICD-10-IM');
    out.push(
      ...checkProblemDates({ state: e.stato, onsetOn: e.dal, resolvedOn: e.risoltoIl }, today),
    );
  }
  if (e.tipo === 'stile_di_vita') {
    // Il fumo codificato per il SIAP (D284): sì, no o non noto, solo per il fumo.
    const smoking = isSmokingFactor(e.fattore);
    if (smoking && !e.fumo && opts.smokingCode === 'required')
      out.push('Fumo: scegli «sì», «no» o «non noto»');
    if (!smoking && e.fumo) out.push('Il valore codificato vale solo per il fumo');
    if (!e.valore && !e.fumo) out.push('Com’è: manca');
  }
  if (e.tipo === 'anamnesi') {
    const family = e.parente !== undefined || e.codice !== undefined || e.etaEsordio !== undefined;
    if (family && e.sezione !== 'familiare')
      out.push('Parente, codice ed età all’esordio valgono solo per l’anamnesi familiare');
    if (e.codice && !ICD9_DIAGNOSIS_PATTERN.test(e.codice))
      out.push('Codice: non è nel formato ICD-9-CM (es. 401.9, 250.00, V17.3)');
    // I numeri della storia ostetrica (D310).
    if (e.conteggi && Object.keys(e.conteggi).length) {
      if (e.sezione !== 'gravidanze')
        out.push('I numeri della storia ostetrica valgono solo per «Gravidanze e parto»');
      out.push(...checkPregnancyCounts(e.conteggi));
    }
  }
  if (e.tipo === 'allergia') {
    if (e.daFarmaco && e.agente && e.agente !== 'farmaco')
      out.push('Allergia da farmaco: l’agente dev’essere un farmaco');
    const agent = e.agente ?? (e.daFarmaco ? 'farmaco' : undefined);
    if (e.codiceAgente) {
      if (!agent) out.push('Codice dell’agente: indica prima di che agente si tratta');
      else if (agent === 'farmaco') {
        if (!AIC_PATTERN.test(e.codiceAgente) && !ATC_PATTERN.test(e.codiceAgente))
          out.push('Codice del farmaco: scrivi l’AIC (9 cifre) o l’ATC (per esempio J01CA04)');
      } else if (!fseDictionaryEntry(FSE_DICTIONARIES.allergens, e.codiceAgente))
        out.push('Codice dell’agente: non è nell’elenco ufficiale degli allergeni');
    }
  }
  if (e.tipo === 'misura') {
    const r = parseMeasureValue(e.valore, measureByKey(e.parametro)!, {
      unit: e.unita,
      limits: opts.measureLimits?.[e.parametro],
    });
    if ('error' in r) out.push(r.error);
  }
  if (e.tipo === 'esame_laboratorio') {
    out.push(
      ...checkLabReference({ minimo: e.minimo, massimo: e.massimo }).map((m) => `${e.esame}: ${m}`),
    );
    if (e.codiceLoinc && !loincEntry(e.codiceLoinc))
      out.push(`${e.esame}: il codice LOINC non è nel dizionario LOINC del Ministero`);
  }
  if (e.tipo === 'dispositivo') {
    if (!fseDictionaryEntry(FSE_DICTIONARIES.devices, e.codiceCnd))
      out.push(
        'Dispositivo: il codice non è nella Classificazione Nazionale dei Dispositivi medici',
      );
    if (e.dal && e.dal > today) out.push('Impianto o fornitura: la data è nel futuro');
  }
  if (e.tipo === 'ricovero') {
    if (!fseDictionaryEntry(FSE_DICTIONARIES.encounterTypes, e.tipoIncontro))
      out.push('Visita o ricovero: il tipo non è nell’elenco ufficiale');
    out.push(...checkPeriod('Visita o ricovero', e.data, e.al, today));
  }
  if (e.tipo === 'procedura') {
    if (e.codice && !icd9Procedure(e.codice))
      out.push('Intervento o procedura: il codice non è fra le procedure ICD-9-CM');
    if (e.codiceDiagnosi && !ICD9_DIAGNOSIS_PATTERN.test(e.codiceDiagnosi))
      out.push('Diagnosi: il codice non è nel formato ICD-9-CM (es. 401.9, 250.00, V17.3)');
    if (e.stato === 'in_corso' && e.al)
      out.push('Intervento o procedura in corso: la data di fine va solo quando è conclusa');
    out.push(...checkPeriod('Intervento o procedura', e.data, e.al, today));
  }
  if (e.tipo === 'piano_di_cura') {
    if (e.attivita === 'terapia' && (!e.codice || !AIC_PATTERN.test(e.codice)))
      out.push('Terapia o vaccinazione: scegli il farmaco o il vaccino dalla banca dati');
    if (
      e.attivita === 'visita' &&
      !fseDictionaryEntry(FSE_DICTIONARIES.encounterTypes, e.codice ?? '')
    )
      out.push('Visita o ricovero: scegli il tipo dall’elenco ufficiale');
    if (e.attivita === 'procedura' && e.codice && !icd9Procedure(e.codice))
      out.push('Intervento o procedura: il codice non è fra le procedure ICD-9-CM');
    if (e.attivita === 'esame' && (!e.codice || !loincEntry(e.codice)))
      out.push('Esame: scegli il codice LOINC dal dizionario del Ministero');
    out.push(...checkPeriod('Quando è prevista', e.dal, e.al, null));
  }
  if (e.tipo === 'rete_di_patologia') {
    if (e.codiceRete && !e.sistemaRete)
      out.push('Rete di patologia: il codice va con il suo sistema di codifica');
    out.push(...checkPeriod('Rete di patologia', e.dal, e.al, today));
    out.push(...checkActEnd('Rete di patologia', e.stato, e.al));
  }
  if (e.tipo === 'screening') out.push(...checkScreening(e.programma, e.test, e.nomeTest));
  if (e.tipo === 'lavoro') {
    if (e.assicurato === 'altro' && !e.assicuratoAltro)
      out.push('Lavoro: con «Altro» si scrive che tipo di assicurato');
    out.push(...checkPeriod('Lavoro', e.dal, e.al, today));
  }
  if (e.tipo === 'dat')
    out.push(
      ...checkAdvanceDirective(e.atto, e.forma, {
        lastName: e.fiduciarioCognome,
        firstName: e.fiduciarioNome,
        phone: e.fiduciarioTelefono,
        email: e.fiduciarioEmail,
        accepted: e.fiduciarioAccetta,
      }),
    );
  if (e.tipo === 'tao') {
    const inr = parseInr(e.inr);
    if ('error' in inr) out.push(inr.error);
    if (!e.terapia && !e.farmaco)
      out.push('TAO: serve il farmaco, dalla terapia del paziente o scritto');
    if (e.terapia && e.farmaco) out.push('TAO: il farmaco è quello della terapia scelta');
    out.push(
      ...checkAnticoagulation({
        on: e.data,
        nextControlOn: e.prossimoControllo,
        doses: e.dosi.map((d) => ({ on: d.giorno, dose: d.dose })),
        targetLow: e.intervalloDa,
        targetHigh: e.intervalloA,
        source: e.fonteInr,
        labResult: e.esame,
      }),
    );
  }
  if (e.tipo === 'glicemie')
    out.push(...checkGlucoseDiary({ on: e.data, readings: glucoseReadingsOf(e) }));
  return out;
}

/** La procedura ICD-9-CM con quel codice, dall'estratto del dizionario del Ministero (D309). */
export function icd9Procedure(code: string): DictionaryEntry | undefined {
  return icd9Procedures().find((p) => p.code === code);
}

export function assertNoIssues(issues: string[]): void {
  if (issues.length) throw new HttpError(400, issues.join('. '), { problemi: issues });
}

/**
 * I problemi da collegare a una voce (D315), senza doppioni: devono essere problemi dello stesso
 * paziente, non annullati, e non la voce stessa. Altrimenti 400, con il motivo.
 */
export async function linkedProblems(
  tx: Database | Tx,
  patientId: string,
  ids: readonly string[] | undefined,
  self?: string,
): Promise<string[]> {
  const wanted = [...new Set(ids ?? [])];
  if (!wanted.length) return [];
  if (self && wanted.includes(self))
    throw new HttpError(400, 'Problemi collegati: una voce non si collega a sé stessa');
  const found = await tx
    .select({ id: clinicalEntry.id })
    .from(clinicalEntry)
    .where(
      and(
        inArray(clinicalEntry.id, wanted),
        eq(clinicalEntry.patientId, patientId),
        eq(clinicalEntry.kind, 'problem'),
        eq(clinicalEntry.status, 'active'),
      ),
    );
  if (found.length !== wanted.length)
    throw new HttpError(
      400,
      'Problemi collegati: si scelgono fra i problemi del paziente non annullati',
    );
  return wanted;
}

/** Scrive la voce e il suo dettaglio, nella transazione dell'utente (storico). */
/**
 * Il motivo per cui le DAT di quel giorno non si scrivono, per l'età del paziente nella cartella
 * (D423), o null. Lo usano la scrittura della voce e l'importazione, che scarta la riga.
 */
export async function advanceDirectiveAgeIssue(
  tx: Tx,
  patientId: string,
  on: string,
): Promise<string | null> {
  const [p] = await tx
    .select({ birthDate: patient.birthDate })
    .from(patient)
    .where(eq(patient.id, patientId));
  return p ? (checkAdvanceDirectiveAge(p.birthDate, on)[0] ?? null) : null;
}

export async function insertEntry(
  tx: Tx,
  patientId: string,
  authorUserId: string,
  e: NewEntry,
): Promise<string> {
  // Le DAT solo dal paziente maggiorenne nel giorno della voce (D423): qui vale per ogni strada
  // che scrive, la voce nuova, l'importazione e i dati dimostrativi.
  if (e.tipo === 'dat') {
    const issue = await advanceDirectiveAgeIssue(tx, patientId, e.data);
    if (issue) throw new HttpError(400, issue);
  }
  const linkedProblemIds =
    e.tipo === 'problema' ? [] : await linkedProblems(tx, patientId, e.problemi);
  const [row] = await tx
    .insert(clinicalEntry)
    .values({
      patientId,
      kind: ENTRY_KIND[e.tipo],
      occurredOn: e.data,
      authorUserId,
      notes: e.note || null,
      reserved: e.riservata ?? false,
      obscured: e.oscurata ?? false,
      reminderOn: e.promemoria ?? null,
      linkedProblemIds,
    })
    .returning({ id: clinicalEntry.id });
  const entryId = row!.id;
  switch (e.tipo) {
    case 'problema':
      await tx.insert(problemDetail).values({
        entryId,
        icdCode: e.codice || null,
        icdSystem: e.categoria === 'organo_mancante' ? MISSING_ORGANS_SYSTEM : e.classificazione,
        icd9OutputCode:
          e.categoria !== 'organo_mancante' && e.classificazione === 'ICD-10-IM'
            ? e.codiceIcd9 || null
            : null,
        description: e.descrizione,
        state: PROBLEM_STATUS_KIND[e.stato],
        onsetOn: e.dal ?? null,
        resolvedOn: e.risoltoIl ?? null,
        openQuestion: e.quesitoAperto ?? false,
        chronic: e.cronico ?? false,
        category: PROBLEM_CATEGORY_KIND[e.categoria],
      });
      break;
    case 'diario':
      if (e.accesso && e.contatto !== 'domicilio')
        throw new HttpError(400, 'Accesso a domicilio: va con il contatto «A domicilio»');
      await tx
        .insert(diaryDetail)
        .values({ entryId, contactType: CONTACT_KIND[e.contatto], text: e.testo });
      if (e.accesso) await insertHomeVisit(tx, patientId, entryId, e.accesso);
      break;
    case 'misura': {
      const def = measureByKey(e.parametro)!;
      // I limiti dello studio li ha già guardati entryIssues: qui forma e unità (D312).
      const parsed = parseMeasureValue(e.valore, def, { unit: e.unita });
      if ('error' in parsed) throw new HttpError(400, parsed.error);
      await tx
        .insert(measurementDetail)
        .values({ entryId, measure: def.label, value: parsed.value, unit: parsed.unit });
      break;
    }
    case 'anamnesi':
      await tx.insert(anamnesisDetail).values({
        entryId,
        section: ANAMNESIS_KIND[e.sezione],
        text: e.testo,
        relativeCode: e.parente ? relativeByKey(e.parente)!.code : null,
        icdCode: e.codice || null,
        onsetAge: e.etaEsordio ?? null,
      });
      // I numeri della storia ostetrica, uno per riga (D310).
      if (e.conteggi && Object.keys(e.conteggi).length)
        await tx
          .insert(anamnesisCount)
          .values(Object.entries(e.conteggi).map(([code, value]) => ({ entryId, code, value })));
      break;
    case 'allergia': {
      const agent = e.agente ?? (e.daFarmaco ? 'farmaco' : undefined);
      await tx.insert(allergyDetail).values({
        entryId,
        substance: e.sostanza,
        reaction: e.reazione || null,
        drugRelated: e.daFarmaco ?? agent === 'farmaco',
        kind: ALLERGY_KIND_DB[e.natura],
        agentCategory: agent ? ALLERGY_AGENT_DB[agent] : null,
        agentCode: e.codiceAgente || null,
        agentSystem: e.codiceAgente
          ? agent === 'farmaco'
            ? AIC_PATTERN.test(e.codiceAgente)
              ? 'AIC'
              : 'ATC'
            : 'ALLERGENI'
          : null,
        criticality: e.criticita ? ALLERGY_CRITICALITY_DB[e.criticita] : null,
      });
      break;
    }
    case 'capacita_motoria':
      await tx
        .insert(functionalStatusDetail)
        .values({ entryId, motorCapacity: motorCapacityByKey(e.capacita)!.code });
      break;
    case 'stile_di_vita':
      await tx.insert(riskFactorDetail).values({
        entryId,
        factor: e.fattore,
        // Senza un testo, il fumo in parole: il Profilo e la cronologia lo leggono così.
        value: e.valore || (e.fumo ? SMOKING_STATUS_LABELS[e.fumo] : ''),
        smokingStatus: e.fumo ?? null,
      });
      break;
    case 'esame_obiettivo': {
      const form = e.modulo ? await checkedScaleForm(tx, patientId, e.modulo, e.punteggio) : null;
      await tx.insert(examinationDetail).values({
        entryId,
        text: form?.text ?? e.testo!,
        scale: form?.scale.nome ?? (e.scala || null),
        score: form ? String(form.total) : e.punteggio || null,
        scaleKey: form?.scale.chiave ?? null,
        scaleVersion: form?.scale.versione ?? null,
        answers: form ? e.modulo!.risposte : null,
      });
      break;
    }
    case 'vaccinazione':
      await insertVaccination(tx, patientId, entryId, e);
      break;
    case 'esame_laboratorio':
      // Il valore e gli estremi si conservano come li scrive il referto, senza conversioni.
      await tx.insert(labResultDetail).values({
        entryId,
        analyte: e.esame,
        value: e.valore,
        unit: e.unita || null,
        referenceLow: e.minimo || null,
        referenceHigh: e.massimo || null,
        referenceText: e.intervallo || null,
        serviceCode: e.codicePrestazione || null,
        loincCode: e.codiceLoinc || null,
        loincDescription: (e.codiceLoinc && loincEntry(e.codiceLoinc)?.description) || null,
      });
      break;
    case 'dispositivo':
      await tx.insert(deviceDetail).values({
        entryId,
        cndCode: e.codiceCnd,
        cndDescription:
          fseDictionaryEntry(FSE_DICTIONARIES.devices, e.codiceCnd)?.description ?? '',
        description: e.descrizione || null,
        suppliedOn: e.dal ?? null,
      });
      break;
    case 'ricovero':
      await tx.insert(encounterDetail).values({
        entryId,
        typeCode: e.tipoIncontro,
        typeDescription:
          fseDictionaryEntry(FSE_DICTIONARIES.encounterTypes, e.tipoIncontro)?.description ?? '',
        facility: e.struttura || null,
        endedOn: e.al ?? null,
        reason: e.motivo || null,
      });
      break;
    case 'procedura': {
      if (e.ricovero) {
        const [linked] = await tx
          .select({ kind: clinicalEntry.kind, status: clinicalEntry.status })
          .from(clinicalEntry)
          .where(and(eq(clinicalEntry.id, e.ricovero), eq(clinicalEntry.patientId, patientId)));
        if (!linked || linked.kind !== 'encounter' || linked.status !== 'active')
          throw new HttpError(
            400,
            'La visita o il ricovero collegato non è fra le voci del paziente',
          );
      }
      await tx.insert(procedureDetail).values({
        entryId,
        code: e.codice || null,
        description: e.descrizione,
        state: ACT_STATE_DB[e.stato],
        endedOn: e.al ?? null,
        reasonCode: e.codiceDiagnosi || null,
        reasonDescription: e.diagnosi || null,
        encounterEntryId: e.ricovero ?? null,
        facility: e.struttura || null,
      });
      break;
    }
    case 'piano_di_cura':
      await tx.insert(carePlanDetail).values({
        entryId,
        activity: CARE_PLAN_ACTIVITY_DB[e.attivita],
        code: e.codice || null,
        codeDescription:
          e.nomeCodice ||
          (e.attivita === 'visita'
            ? fseDictionaryEntry(FSE_DICTIONARIES.encounterTypes, e.codice ?? '')?.description
            : e.attivita === 'procedura' && e.codice
              ? icd9Procedure(e.codice)?.description
              : e.attivita === 'esame' && e.codice
                ? loincEntry(e.codice)?.description
                : undefined) ||
          null,
        atcCode: e.atc || null,
        description: e.descrizione,
        plannedFrom: e.dal,
        plannedTo: e.al ?? null,
      });
      break;
    case 'donazione_organi':
      await tx.insert(organDonationDetail).values({
        entryId,
        choice: ORGAN_DONATION_DB[e.scelta],
        declaredWhere: e.dove || null,
      });
      break;
    case 'screening':
      await tx.insert(screeningDetail).values({
        entryId,
        program: SCREENING_PROGRAM_DB[e.programma],
        test: SCREENING_TEST_DB[e.test],
        testName: e.nomeTest || null,
        result: e.esito ? SCREENING_RESULT_DB[e.esito] : null,
      });
      break;
    case 'lavoro':
      await tx.insert(workDetail).values({
        entryId,
        employer: e.datore,
        startedOn: e.dal ?? null,
        endedOn: e.al ?? null,
        insuredKind: WORK_INSURED_KIND_DB[e.assicurato],
        insuredOther: e.assicurato === 'altro' ? e.assicuratoAltro || null : null,
        street: e.via || null,
        streetNumber: e.civico || null,
        postalCode: e.cap || null,
        istatCode: e.comune || null,
        sector: e.settore ? WORK_SECTOR_DB[e.settore] : null,
        subsector: e.sottosettore || null,
        task: e.mansione || null,
        exposures: e.esposizioni || null,
      });
      break;
    case 'dat':
      await tx.insert(advanceDirectiveDetail).values({
        entryId,
        act: ADVANCE_DIRECTIVE_ACT_DB[e.atto],
        form: ADVANCE_DIRECTIVE_FORM_DB[e.forma],
        whereKept: e.reperibili || null,
        fiduciaryLastName: e.fiduciarioCognome || null,
        fiduciaryFirstName: e.fiduciarioNome || null,
        fiduciaryPhone: e.fiduciarioTelefono || null,
        fiduciaryEmail: e.fiduciarioEmail || null,
        fiduciaryAccepted: !!e.fiduciarioAccetta,
      });
      break;
    case 'consenso_informato': {
      if (e.procedura) {
        const [linked] = await tx
          .select({ kind: clinicalEntry.kind, status: clinicalEntry.status })
          .from(clinicalEntry)
          .where(and(eq(clinicalEntry.id, e.procedura), eq(clinicalEntry.patientId, patientId)));
        if (!linked || linked.kind !== 'procedure' || linked.status !== 'active')
          throw new HttpError(400, 'La procedura collegata non è fra le voci del paziente');
      }
      await tx.insert(informedConsentDetail).values({
        entryId,
        treatment: e.trattamento,
        outcome: INFORMED_CONSENT_OUTCOME_DB[e.esito],
        mode: INFORMED_CONSENT_MODE_DB[e.modo],
        expressedBy: e.espressoDa || null,
        informationWaived: !!e.rinunciaInformazioni,
        procedureEntryId: e.procedura ?? null,
      });
      break;
    }
    case 'tao': {
      const inr = parseInr(e.inr);
      if ('error' in inr) throw new HttpError(400, inr.error);
      let drugName = e.farmaco ?? '';
      if (e.terapia) {
        const [t] = await tx
          .select({ name: therapy.drugName })
          .from(therapy)
          .where(and(eq(therapy.id, e.terapia), eq(therapy.patientId, patientId)));
        if (!t) throw new HttpError(400, 'La terapia scelta non è fra quelle del paziente');
        drugName = t.name;
      }
      if (!drugName) throw new HttpError(400, 'TAO: serve il farmaco');
      if (e.esame) {
        const [lab] = await tx
          .select({
            kind: clinicalEntry.kind,
            status: clinicalEntry.status,
            on: clinicalEntry.occurredOn,
            analyte: labResultDetail.analyte,
            loincCode: labResultDetail.loincCode,
            value: labResultDetail.value,
          })
          .from(clinicalEntry)
          .innerJoin(labResultDetail, eq(labResultDetail.entryId, clinicalEntry.id))
          .where(and(eq(clinicalEntry.id, e.esame), eq(clinicalEntry.patientId, patientId)));
        if (!lab || lab.kind !== 'lab_result' || lab.status !== 'active' || !isInrResult(lab))
          throw new HttpError(400, 'L’esame scelto non è un INR fra quelli del paziente');
        if (lab.on > e.data) throw new HttpError(400, 'TAO: il referto viene dopo il controllo');
        const fromLab = parseInr(lab.value);
        if ('error' in fromLab || fromLab.value !== inr.value)
          throw new HttpError(400, 'TAO: l’INR è diverso da quello del referto');
      }
      // Gli estremi come numeri con il punto: i controlli formali li hanno già letti.
      const bound = (t: string | undefined) => {
        const v = t ? parseInr(t) : undefined;
        return v && 'value' in v ? v.value : null;
      };
      await tx.insert(anticoagulationDetail).values({
        entryId,
        therapyId: e.terapia ?? null,
        drugName,
        inr: inr.value,
        inrSource: INR_SOURCE_DB[e.fonteInr],
        labResultEntryId: e.esame ?? null,
        targetLow: bound(e.intervalloDa),
        targetHigh: bound(e.intervalloA),
        doseUnit: ANTICOAGULANT_DOSE_UNIT_DB[e.unitaDose],
        doses: e.dosi.map((d) => ({ on: d.giorno, dose: d.dose })),
        nextControlOn: e.prossimoControllo,
      });
      break;
    }
    case 'glicemie': {
      // I controlli di forma anche qui, per ogni strada che scrive: la voce nuova, l'importazione e
      // i dati dimostrativi. I valori si salvano in ordine, con il numero letto dal controllo.
      const readings = glucoseReadingsOf(e);
      assertNoIssues(checkGlucoseDiary({ on: e.data, readings }));
      await tx.insert(glucoseDiaryDetail).values({
        entryId,
        source: GLUCOSE_SOURCE_DB[e.fonte],
        device: e.glucometro || null,
        readings: sortGlucoseReadings(readings).map((r) => {
          const v = parseGlucose(r.value, r.unit);
          if ('error' in v) throw new HttpError(400, v.error);
          return {
            on: r.on,
            at: r.at,
            moment: GLUCOSE_MOMENT_DB[r.moment],
            value: v.value,
            unit: r.unit,
          };
        }),
      });
      break;
    }
    case 'rete_di_patologia':
      await tx.insert(diseaseNetworkDetail).values({
        entryId,
        networkCode: e.codiceRete || null,
        networkCodeSystem: e.codiceRete ? e.sistemaRete || null : null,
        networkName: e.rete,
        joinedOn: e.dal ?? null,
        state: ACT_STATE_DB[e.stato],
        leftOn: e.al ?? null,
      });
      break;
  }
  return entryId;
}

/** Sistema dei codici degli organi mancanti nel dettaglio del problema. */
export const MISSING_ORGANS_SYSTEM = 'Organi mancanti (ICD-10)';

/** Dettaglio di una voce nell'interfaccia, con le parole dei requisiti. */
export type EntryDetail =
  | {
      descrizione: string;
      codice: string | null;
      sistema: string;
      /** Con ICD-10-IM: il codice ICD-9-CM scelto per le uscite (D311). */
      codiceIcd9: string | null;
      stato: ProblemStatus;
      dal: string | null;
      risoltoIl: string | null;
      quesitoAperto: boolean;
      cronico: boolean;
      categoria: string | undefined;
    }
  | { contatto: string | undefined; testo: string; accesso?: HomeVisitView }
  | { parametro: string; valore: string; unita: string }
  | {
      sezione: string | undefined;
      testo: string;
      parente: string | null;
      codice: string | null;
      etaEsordio: number | null;
      /** I numeri della storia ostetrica per codice LOINC (D310). */
      conteggi: Record<string, number> | null;
    }
  | {
      sostanza: string;
      reazione: string | null;
      daFarmaco: boolean;
      natura: string | undefined;
      agente: string | null;
      codiceAgente: string | null;
      sistemaAgente: string | null;
      criticita: string | null;
      attiva: boolean;
    }
  | { fattore: string; valore: string; fumo: string | null }
  | {
      testo: string;
      scala: string | null;
      punteggio: string | null;
      /** La scala del catalogo compilata (D390), o null per l'esame obiettivo scritto a mano. */
      modulo: {
        chiave: string;
        versione: string | null;
        risposte: Record<string, string> | null;
      } | null;
    }
  | { capacita: string | null; codice: string }
  | {
      vaccino: string;
      lotto: string | null;
      dose: number | null;
      campagna: string | null;
      aic: string | null;
      atc: string | null;
      stagione: string | null;
      categoria: string | null;
    }
  | {
      esame: string;
      valore: string;
      unita: string | null;
      minimo: string | null;
      massimo: string | null;
      intervallo: string | null;
      codicePrestazione: string | null;
      codiceLoinc: string | null;
      descrizioneLoinc: string | null;
      unitaUcum: boolean;
    }
  | { codiceCnd: string; dispositivo: string; descrizione: string | null; dal: string | null }
  | {
      tipoIncontro: string;
      incontro: string;
      struttura: string | null;
      al: string | null;
      motivo: string | null;
    }
  | {
      descrizione: string;
      codice: string | null;
      procedura: string | null;
      stato: string | undefined;
      al: string | null;
      codiceDiagnosi: string | null;
      diagnosi: string | null;
      ricovero: string | null;
      struttura: string | null;
    }
  | {
      attivita: string | undefined;
      descrizione: string;
      codice: string | null;
      nomeCodice: string | null;
      atc: string | null;
      dal: string;
      al: string | null;
      fattaIl: string | null;
    }
  | { scelta: string | undefined; dove: string | null }
  | {
      rete: string;
      codiceRete: string | null;
      sistemaRete: string | null;
      dal: string | null;
      stato: string | undefined;
      al: string | null;
    }
  | {
      programma: string | undefined;
      test: string | undefined;
      nomeTest: string | null;
      esito: string | undefined;
    }
  | {
      datore: string;
      dal: string | null;
      al: string | null;
      assicurato: string | undefined;
      assicuratoAltro: string | null;
      via: string | null;
      civico: string | null;
      cap: string | null;
      comune: string | null;
      settore: string | undefined;
      sottosettore: string | null;
      mansione: string | null;
      esposizioni: string | null;
    }
  | {
      atto: string | undefined;
      forma: string | undefined;
      reperibili: string | null;
      fiduciarioCognome: string | null;
      fiduciarioNome: string | null;
      fiduciarioTelefono: string | null;
      fiduciarioEmail: string | null;
      fiduciarioAccetta: boolean;
      documenti: EntryDocument[];
    }
  | {
      trattamento: string;
      esito: string | undefined;
      modo: string | undefined;
      espressoDa: string | null;
      rinunciaInformazioni: boolean;
      procedura: string | null;
      documenti: EntryDocument[];
    }
  | {
      terapia: string | null;
      farmaco: string;
      inr: string;
      fonteInr: string | undefined;
      esame: string | null;
      intervalloDa: string | null;
      intervalloA: string | null;
      unitaDose: string | undefined;
      dosi: { giorno: string; dose: string }[];
      prossimoControllo: string;
    }
  | {
      fonte: string | undefined;
      glucometro: string | null;
      valori: {
        giorno: string;
        ora: string | null;
        momento: string | undefined;
        valore: string;
        unita: string;
      }[];
    };

/** Un documento allegato a una voce (D421): la copia delle DAT, il consenso firmato. */
export interface EntryDocument {
  id: string;
  nome: string;
  tipo: string;
}

/** I dettagli delle voci, per id. */
async function loadDetails(db: Database | Tx, ids: string[]) {
  const out = new Map<string, EntryDetail>();
  if (!ids.length) return out;
  for (const r of await db.select().from(problemDetail).where(inArray(problemDetail.entryId, ids)))
    out.set(r.entryId, {
      descrizione: r.description,
      codice: r.icdCode,
      sistema: r.icdSystem,
      codiceIcd9: r.icd9OutputCode,
      stato: problemStatusFromKind(r.state),
      dal: r.onsetOn,
      risoltoIl: r.resolvedOn,
      quesitoAperto: r.openQuestion,
      cronico: r.chronic,
      categoria: keyOf(PROBLEM_CATEGORY_KIND, r.category),
    });
  for (const r of await db.select().from(diaryDetail).where(inArray(diaryDetail.entryId, ids)))
    out.set(r.entryId, { contatto: keyOf(CONTACT_KIND, r.contactType), testo: r.text });
  // L'accesso a domicilio della nota (D353).
  for (const r of await db
    .select()
    .from(homeVisitDetail)
    .where(inArray(homeVisitDetail.entryId, ids))) {
    const d = out.get(r.entryId);
    if (d && 'contatto' in d) out.set(r.entryId, { ...d, accesso: homeVisitView(r) });
  }
  for (const r of await db
    .select()
    .from(measurementDetail)
    .where(inArray(measurementDetail.entryId, ids)))
    out.set(r.entryId, { parametro: r.measure, valore: r.value, unita: r.unit });
  // I numeri della storia ostetrica per voce, nell'ordine dei numeri del dominio (D310).
  const counts = new Map<string, Record<string, number>>();
  const countOrder = new Map<string, number>(PREGNANCY_COUNTS.map((c, i) => [c.code, i]));
  const countRows = await db
    .select()
    .from(anamnesisCount)
    .where(inArray(anamnesisCount.entryId, ids));
  countRows.sort((a, b) => (countOrder.get(a.code) ?? 99) - (countOrder.get(b.code) ?? 99));
  for (const r of countRows) counts.set(r.entryId, { ...counts.get(r.entryId), [r.code]: r.value });
  for (const r of await db
    .select()
    .from(anamnesisDetail)
    .where(inArray(anamnesisDetail.entryId, ids)))
    out.set(r.entryId, {
      sezione: keyOf(ANAMNESIS_KIND, r.section),
      testo: r.text,
      parente: r.relativeCode ? (relativeByCode(r.relativeCode)?.key ?? null) : null,
      codice: r.icdCode,
      etaEsordio: r.onsetAge,
      conteggi: counts.get(r.entryId) ?? null,
    });
  for (const r of await db.select().from(allergyDetail).where(inArray(allergyDetail.entryId, ids)))
    out.set(r.entryId, {
      sostanza: r.substance,
      reazione: r.reaction,
      daFarmaco: r.drugRelated,
      natura: keyOf(ALLERGY_KIND_DB, r.kind),
      agente: r.agentCategory ? (keyOf(ALLERGY_AGENT_DB, r.agentCategory) ?? null) : null,
      codiceAgente: r.agentCode,
      sistemaAgente: r.agentSystem,
      criticita: r.criticality ? (keyOf(ALLERGY_CRITICALITY_DB, r.criticality) ?? null) : null,
      attiva: r.active,
    });
  for (const r of await db
    .select()
    .from(functionalStatusDetail)
    .where(inArray(functionalStatusDetail.entryId, ids)))
    out.set(r.entryId, {
      capacita: MOTOR_CAPACITIES.find((m) => m.code === r.motorCapacity)?.key ?? null,
      codice: r.motorCapacity,
    });
  for (const r of await db
    .select()
    .from(riskFactorDetail)
    .where(inArray(riskFactorDetail.entryId, ids)))
    out.set(r.entryId, { fattore: r.factor, valore: r.value, fumo: r.smokingStatus });
  for (const r of await db
    .select()
    .from(examinationDetail)
    .where(inArray(examinationDetail.entryId, ids)))
    out.set(r.entryId, {
      testo: r.text,
      scala: r.scale,
      punteggio: r.score,
      modulo: r.scaleKey
        ? { chiave: r.scaleKey, versione: r.scaleVersion, risposte: r.answers }
        : null,
    });
  for (const r of await db
    .select()
    .from(vaccinationDetail)
    .where(inArray(vaccinationDetail.entryId, ids)))
    out.set(r.entryId, {
      vaccino: r.vaccine,
      lotto: r.lot,
      dose: r.doseNumber,
      campagna: r.campaign,
      aic: r.aicCode,
      atc: r.atcCode,
      stagione: r.influenzaSeason,
      categoria: r.riskCategory,
    });
  for (const r of await db
    .select()
    .from(labResultDetail)
    .where(inArray(labResultDetail.entryId, ids)))
    out.set(r.entryId, {
      esame: r.analyte,
      valore: r.value,
      unita: r.unit,
      minimo: r.referenceLow,
      massimo: r.referenceHigh,
      intervallo: r.referenceText,
      codicePrestazione: r.serviceCode,
      codiceLoinc: r.loincCode,
      descrizioneLoinc: r.loincDescription,
      // L'unità è UCUM se è esattamente un codice del dizionario del Ministero (D310).
      unitaUcum: r.unit ? ucumUnit(r.unit) !== undefined : false,
    });
  for (const r of await db.select().from(deviceDetail).where(inArray(deviceDetail.entryId, ids)))
    out.set(r.entryId, {
      codiceCnd: r.cndCode,
      dispositivo: r.cndDescription,
      descrizione: r.description,
      dal: r.suppliedOn,
    });
  for (const r of await db
    .select()
    .from(encounterDetail)
    .where(inArray(encounterDetail.entryId, ids)))
    out.set(r.entryId, {
      tipoIncontro: r.typeCode,
      incontro: r.typeDescription,
      struttura: r.facility,
      al: r.endedOn,
      motivo: r.reason,
    });
  for (const r of await db
    .select()
    .from(procedureDetail)
    .where(inArray(procedureDetail.entryId, ids)))
    out.set(r.entryId, {
      descrizione: r.description,
      codice: r.code,
      procedura: r.code ? (icd9Procedure(r.code)?.description ?? null) : null,
      stato: keyOf(ACT_STATE_DB, r.state),
      al: r.endedOn,
      codiceDiagnosi: r.reasonCode,
      diagnosi: r.reasonDescription,
      ricovero: r.encounterEntryId,
      struttura: r.facility,
    });
  for (const r of await db
    .select()
    .from(carePlanDetail)
    .where(inArray(carePlanDetail.entryId, ids)))
    out.set(r.entryId, {
      attivita: keyOf(CARE_PLAN_ACTIVITY_DB, r.activity),
      descrizione: r.description,
      codice: r.code,
      nomeCodice: r.codeDescription,
      atc: r.atcCode,
      dal: r.plannedFrom,
      al: r.plannedTo,
      fattaIl: r.doneOn,
    });
  for (const r of await db
    .select()
    .from(organDonationDetail)
    .where(inArray(organDonationDetail.entryId, ids)))
    out.set(r.entryId, { scelta: keyOf(ORGAN_DONATION_DB, r.choice), dove: r.declaredWhere });
  for (const r of await db
    .select()
    .from(diseaseNetworkDetail)
    .where(inArray(diseaseNetworkDetail.entryId, ids)))
    out.set(r.entryId, {
      rete: r.networkName,
      codiceRete: r.networkCode,
      sistemaRete: r.networkCodeSystem,
      dal: r.joinedOn,
      stato: keyOf(ACT_STATE_DB, r.state),
      al: r.leftOn,
    });
  for (const r of await db
    .select()
    .from(screeningDetail)
    .where(inArray(screeningDetail.entryId, ids)))
    out.set(r.entryId, {
      programma: keyOf(SCREENING_PROGRAM_DB, r.program),
      test: keyOf(SCREENING_TEST_DB, r.test),
      nomeTest: r.testName,
      esito: r.result ? keyOf(SCREENING_RESULT_DB, r.result) : undefined,
    });
  for (const r of await db.select().from(workDetail).where(inArray(workDetail.entryId, ids)))
    out.set(r.entryId, {
      datore: r.employer,
      dal: r.startedOn,
      al: r.endedOn,
      assicurato: keyOf(WORK_INSURED_KIND_DB, r.insuredKind),
      assicuratoAltro: r.insuredOther,
      via: r.street,
      civico: r.streetNumber,
      cap: r.postalCode,
      comune: r.istatCode,
      settore: r.sector ? keyOf(WORK_SECTOR_DB, r.sector) : undefined,
      sottosettore: r.subsector,
      mansione: r.task,
      esposizioni: r.exposures,
    });
  const documents = await entryDocuments(db, ids);
  for (const r of await db
    .select()
    .from(advanceDirectiveDetail)
    .where(inArray(advanceDirectiveDetail.entryId, ids)))
    out.set(r.entryId, {
      atto: keyOf(ADVANCE_DIRECTIVE_ACT_DB, r.act),
      forma: keyOf(ADVANCE_DIRECTIVE_FORM_DB, r.form),
      reperibili: r.whereKept,
      fiduciarioCognome: r.fiduciaryLastName,
      fiduciarioNome: r.fiduciaryFirstName,
      fiduciarioTelefono: r.fiduciaryPhone,
      fiduciarioEmail: r.fiduciaryEmail,
      fiduciarioAccetta: r.fiduciaryAccepted,
      documenti: documents.get(r.entryId) ?? [],
    });
  for (const r of await db
    .select()
    .from(informedConsentDetail)
    .where(inArray(informedConsentDetail.entryId, ids)))
    out.set(r.entryId, {
      trattamento: r.treatment,
      esito: keyOf(INFORMED_CONSENT_OUTCOME_DB, r.outcome),
      modo: keyOf(INFORMED_CONSENT_MODE_DB, r.mode),
      espressoDa: r.expressedBy,
      rinunciaInformazioni: r.informationWaived,
      procedura: r.procedureEntryId,
      documenti: documents.get(r.entryId) ?? [],
    });
  for (const r of await db
    .select()
    .from(anticoagulationDetail)
    .where(inArray(anticoagulationDetail.entryId, ids)))
    out.set(r.entryId, {
      terapia: r.therapyId,
      farmaco: r.drugName,
      inr: r.inr,
      fonteInr: keyOf(INR_SOURCE_DB, r.inrSource),
      esame: r.labResultEntryId,
      intervalloDa: r.targetLow,
      intervalloA: r.targetHigh,
      unitaDose: keyOf(ANTICOAGULANT_DOSE_UNIT_DB, r.doseUnit),
      dosi: r.doses.map((d) => ({ giorno: d.on, dose: d.dose })),
      prossimoControllo: r.nextControlOn,
    });
  for (const r of await db
    .select()
    .from(glucoseDiaryDetail)
    .where(inArray(glucoseDiaryDetail.entryId, ids)))
    out.set(r.entryId, {
      fonte: keyOf(GLUCOSE_SOURCE_DB, r.source),
      glucometro: r.device,
      valori: r.readings.map((v) => ({
        giorno: v.on,
        ora: v.at,
        momento: keyOf(GLUCOSE_MOMENT_DB, v.moment),
        valore: v.value,
        unita: v.unit,
      })),
    });
  return out;
}

export interface EntryView {
  id: string;
  tipo: EntryType;
  data: string;
  autore: string;
  note: string | null;
  riservata: boolean;
  oscurata: boolean;
  promemoria: string | null;
  /** Il giorno in cui il medico ha segnato il promemoria come fatto (D314). */
  promemoriaFattoIl: string | null;
  stato: 'attiva' | 'annullata';
  annullataIl: Date | null;
  motivoAnnullamento: string | null;
  dettaglio: EntryDetail | null;
  /** I problemi collegati che chi legge può vedere (D315). */
  problemi: LinkedProblem[];
}

/** Un problema collegato a una voce, come lo vede chi legge (D315). */
export interface LinkedProblem {
  id: string;
  descrizione: string;
  codice: string | null;
  classificazione: string | null;
}

/**
 * I problemi con quegli identificativi, per i collegamenti delle voci (D315): non annullati, i
 * riservati solo per chi li legge, e per un collega dell'AFT né riservati né oscurati.
 */
export async function problemsById(
  db: Database | Tx,
  ids: Iterable<string>,
  opts: { reservedAllowed: boolean; shared?: boolean },
): Promise<Map<string, LinkedProblem>> {
  const wanted = [...new Set(ids)];
  const out = new Map<string, LinkedProblem>();
  if (!wanted.length) return out;
  const rows = await db
    .select({ id: clinicalEntry.id, d: problemDetail })
    .from(clinicalEntry)
    .innerJoin(problemDetail, eq(problemDetail.entryId, clinicalEntry.id))
    .where(
      and(
        inArray(clinicalEntry.id, wanted),
        eq(clinicalEntry.status, 'active'),
        opts.reservedAllowed ? undefined : eq(clinicalEntry.reserved, false),
        opts.shared ? eq(clinicalEntry.obscured, false) : undefined,
      ),
    );
  for (const { id, d } of rows)
    out.set(id, {
      id,
      descrizione: d.description,
      codice: d.icdCode,
      classificazione: d.icdCode ? d.icdSystem : null,
    });
  return out;
}

/** I problemi collegati di una voce, nell'ordine in cui il medico li ha scelti (D315). */
export const linkedOf = (ids: readonly string[], problems: Map<string, LinkedProblem>) =>
  ids.flatMap((id) => {
    const p = problems.get(id);
    return p ? [p] : [];
  });

/** Le voci scritte dalla cartella, dalla più recente; le riservate solo a chi può leggerle. */
export async function listEntries(
  db: Database,
  patientId: string,
  opts: { tipo?: EntryType; reservedAllowed: boolean; includeAnnulled: boolean },
): Promise<EntryView[]> {
  const kinds = opts.tipo ? [ENTRY_KIND[opts.tipo]] : ENTRY_TYPES.map((t) => ENTRY_KIND[t]);
  const rows = await db
    .select({ e: clinicalEntry, autore: appUser.displayName })
    .from(clinicalEntry)
    .innerJoin(appUser, eq(appUser.id, clinicalEntry.authorUserId))
    .where(
      and(
        eq(clinicalEntry.patientId, patientId),
        inArray(clinicalEntry.kind, kinds),
        opts.reservedAllowed ? undefined : eq(clinicalEntry.reserved, false),
        opts.includeAnnulled ? undefined : eq(clinicalEntry.status, 'active'),
      ),
    )
    .orderBy(desc(clinicalEntry.occurredOn), desc(clinicalEntry.createdAt));
  const details = await loadDetails(
    db,
    rows.map((r) => r.e.id),
  );
  const problems = await problemsById(
    db,
    rows.flatMap((r) => r.e.linkedProblemIds),
    { reservedAllowed: opts.reservedAllowed },
  );
  return rows.map(({ e, autore }) => ({
    id: e.id,
    tipo: entryTypeOf(e.kind)!,
    data: e.occurredOn,
    autore,
    note: e.notes,
    riservata: e.reserved,
    oscurata: e.obscured,
    promemoria: e.reminderOn,
    promemoriaFattoIl: e.reminderDoneAt ? studioDay(e.reminderDoneAt) : null,
    stato: e.status === 'annulled' ? 'annullata' : 'attiva',
    annullataIl: e.annulledAt,
    motivoAnnullamento: e.annulReason,
    dettaglio: details.get(e.id) ?? null,
    problemi: linkedOf(e.linkedProblemIds, problems),
  }));
}

/** Andamento dei parametri nel tempo: una serie per parametro, dalla data più vecchia. */
export async function measurementSeries(db: Database, patientId: string, reservedAllowed: boolean) {
  const rows = await db
    .select({
      id: clinicalEntry.id,
      data: clinicalEntry.occurredOn,
      parametro: measurementDetail.measure,
      valore: measurementDetail.value,
      unita: measurementDetail.unit,
    })
    .from(measurementDetail)
    .innerJoin(clinicalEntry, eq(clinicalEntry.id, measurementDetail.entryId))
    .where(
      and(
        eq(clinicalEntry.patientId, patientId),
        eq(clinicalEntry.status, 'active'),
        reservedAllowed ? undefined : eq(clinicalEntry.reserved, false),
      ),
    )
    .orderBy(asc(clinicalEntry.occurredOn), asc(clinicalEntry.createdAt));
  const series = new Map<
    string,
    { parametro: string; unita: string; valori: { id: string; data: string; valore: string }[] }
  >();
  for (const r of rows) {
    // Stesso parametro con unità diverse: serie diverse, per non mescolare le scale.
    const key = `${r.parametro}\u0000${r.unita}`;
    const s = series.get(key) ?? { parametro: r.parametro, unita: r.unita, valori: [] };
    s.valori.push({ id: r.id, data: r.data, valore: r.valore });
    series.set(key, s);
  }
  return [...series.values()];
}

/** La voce del paziente, se chi la chiede può vederla; altrimenti 404. */
export async function loadEntry(
  db: Database | Tx,
  patientId: string,
  entryId: string,
  reservedAllowed: boolean,
) {
  const [e] = await db
    .select()
    .from(clinicalEntry)
    .where(and(eq(clinicalEntry.id, entryId), eq(clinicalEntry.patientId, patientId)));
  if (!e || (e.reserved && !reservedAllowed)) throw new HttpError(404, 'Voce non trovata');
  return e;
}

/** Modifica ammessa: riservata, oscurata, promemoria; per i problemi stato e quesito. */
export async function patchEntry(
  tx: Tx,
  entry: typeof clinicalEntry.$inferSelect,
  patch: z.infer<typeof entryPatchBody>,
  today: string,
  /** Chi modifica e quando: per il promemoria fatto (D314). */
  by: { userId: string; at: Date },
): Promise<void> {
  if (entry.status === 'annulled') throw new HttpError(409, 'La voce è annullata: non si modifica');
  const problemFields =
    patch.stato !== undefined ||
    patch.risoltoIl !== undefined ||
    patch.quesitoAperto !== undefined ||
    patch.cronico !== undefined;
  if (problemFields && entry.kind !== 'problem')
    throw new HttpError(
      400,
      'Stato, risoluzione, quesito aperto e cronicità valgono solo per i problemi',
    );
  if (patch.allergiaAttiva !== undefined) {
    if (entry.kind !== 'allergy')
      throw new HttpError(400, 'Attiva o non più attiva vale solo per le allergie');
    await tx
      .update(allergyDetail)
      .set({ active: patch.allergiaAttiva })
      .where(eq(allergyDetail.entryId, entry.id));
  }
  if (patch.fattaIl !== undefined) {
    if (entry.kind !== 'care_plan')
      throw new HttpError(400, '«Fatta il» vale solo per le attività del piano di cura');
    if (patch.fattaIl && patch.fattaIl > today)
      throw new HttpError(400, 'Fatta il: la data è nel futuro');
    await tx
      .update(carePlanDetail)
      .set({ doneOn: patch.fattaIl })
      .where(eq(carePlanDetail.entryId, entry.id));
  }
  if (patch.statoRete !== undefined || patch.reteAl !== undefined) {
    if (entry.kind !== 'disease_network')
      throw new HttpError(400, 'Stato e fine valgono solo per le reti di patologia');
    const [current] = await tx
      .select()
      .from(diseaseNetworkDetail)
      .where(eq(diseaseNetworkDetail.entryId, entry.id));
    if (!current) throw new HttpError(409, 'Rete di patologia senza dettaglio');
    const state = patch.statoRete ?? keyOf(ACT_STATE_DB, current.state) ?? 'in_corso';
    const leftOn = patch.reteAl !== undefined ? patch.reteAl : current.leftOn;
    assertNoIssues([
      ...checkPeriod('Rete di patologia', current.joinedOn, leftOn, today),
      ...checkActEnd('Rete di patologia', state, leftOn),
    ]);
    await tx
      .update(diseaseNetworkDetail)
      .set({ state: ACT_STATE_DB[state], leftOn })
      .where(eq(diseaseNetworkDetail.entryId, entry.id));
  }
  if (patch.promemoria && patch.promemoria < entry.occurredOn)
    throw new HttpError(400, 'Promemoria: la data viene prima di quella della voce');
  const common: Partial<typeof clinicalEntry.$inferInsert> = {};
  // I problemi collegati, scelti di nuovo tutti insieme (D315). Chi scrive le voci legge anche le
  // riservate (permessi del dominio, medico titolare o autorizzato): vede tutti i problemi
  // collegati, e non ne stacca uno che non vede.
  if (patch.problemi !== undefined) {
    if (entry.kind === 'problem')
      throw new HttpError(400, 'Problemi collegati: un problema non si collega ad altri problemi');
    common.linkedProblemIds = await linkedProblems(tx, entry.patientId, patch.problemi, entry.id);
  }
  if (patch.riservata !== undefined) common.reserved = patch.riservata;
  if (patch.oscurata !== undefined) common.obscured = patch.oscurata;
  // Una data nuova, o nessuna, riapre il promemoria: il «fatto» valeva per la data di prima (D314).
  if (patch.promemoria !== undefined)
    Object.assign(common, {
      reminderOn: patch.promemoria,
      reminderDoneAt: null,
      reminderDoneBy: null,
    });
  if (patch.promemoriaFatto !== undefined) {
    if (!entry.reminderOn) throw new HttpError(409, 'La voce non ha un promemoria');
    if (patch.promemoriaFatto && entry.reminderDoneAt)
      throw new HttpError(409, 'Il promemoria è già segnato come fatto');
    Object.assign(
      common,
      patch.promemoriaFatto
        ? { reminderDoneAt: by.at, reminderDoneBy: by.userId }
        : { reminderDoneAt: null, reminderDoneBy: null },
    );
  }
  if (Object.keys(common).length)
    await tx.update(clinicalEntry).set(common).where(eq(clinicalEntry.id, entry.id));
  if (!problemFields) return;
  const [current] = await tx
    .select()
    .from(problemDetail)
    .where(eq(problemDetail.entryId, entry.id));
  if (!current) throw new HttpError(409, 'Problema senza dettaglio');
  const state = patch.stato ?? problemStatusFromKind(current.state);
  // Lasciando «risolto», la data di risoluzione si toglie se non se ne indica un'altra.
  const resolvedOn =
    patch.risoltoIl !== undefined
      ? patch.risoltoIl
      : state !== 'risolto'
        ? null
        : current.resolvedOn;
  assertNoIssues(checkProblemDates({ state, onsetOn: current.onsetOn, resolvedOn }, today));
  await tx
    .update(problemDetail)
    .set({
      state: PROBLEM_STATUS_KIND[state],
      resolvedOn,
      ...(patch.quesitoAperto !== undefined ? { openQuestion: patch.quesitoAperto } : {}),
      ...(patch.cronico !== undefined ? { chronic: patch.cronico } : {}),
    })
    .where(eq(problemDetail.entryId, entry.id));
}

/** Annullamento con motivo: la voce resta, con chi e quando l'ha annullata. */
export async function annulEntry(
  tx: Tx,
  entry: typeof clinicalEntry.$inferSelect,
  userId: string,
  reason: string,
  at: Date,
): Promise<void> {
  if (entry.status === 'annulled') throw new HttpError(409, 'La voce è già annullata');
  await tx
    .update(clinicalEntry)
    .set({ status: 'annulled', annulledAt: at, annulledBy: userId, annulReason: reason })
    .where(eq(clinicalEntry.id, entry.id));
}

/**
 * I documenti allegati alle voci (D421), in ordine di arrivo: quelli tolti no. Si aprono con
 * `/api/pazienti/:id/allegati/:allegatoId`, che guarda la riservatezza della voce.
 */
async function entryDocuments(db: Database | Tx, ids: string[]) {
  const out = new Map<string, EntryDocument[]>();
  if (!ids.length) return out;
  for (const a of await db
    .select({
      id: attachment.id,
      entryId: attachment.entryId,
      filename: attachment.filename,
      mediaType: attachment.mediaType,
    })
    .from(attachment)
    .where(and(inArray(attachment.entryId, ids), isNull(attachment.removedAt)))
    .orderBy(asc(attachment.createdAt))) {
    const list = out.get(a.entryId!) ?? [];
    list.push({ id: a.id, nome: a.filename, tipo: a.mediaType });
    out.set(a.entryId!, list);
  }
  return out;
}
