import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { patient } from './patients';
import { appUser, archive } from './users';

export const clinicalEntryKind = pgEnum('clinical_entry_kind', [
  'problem',
  'diary',
  'measurement',
  'anamnesis',
  'allergy',
  'risk_factor',
  'examination',
  'vaccination',
  'lab_result',
  'report',
  'functional_status',
  // Le voci delle sezioni del Profilo che mancavano al caso 476 (D309).
  'device',
  'procedure',
  'encounter',
  'care_plan',
  'organ_donation',
  'disease_network',
  // Dati nuovi fuori dal dispositivo medico (D385, D420).
  'screening',
  'work',
  // Volontà del paziente e consenso informato (D421).
  'advance_directive',
  'informed_consent',
  // Diario della terapia anticoagulante orale (D422).
  'anticoagulation',
  // Glicemie del glucometro del paziente (D424).
  'glucose_diary',
]);
export const entryStatus = pgEnum('entry_status', ['active', 'annulled']);

/**
 * Voce clinica: i campi comuni a tutti i tipi. Il dettaglio è nella tabella del suo tipo.
 * Le voci non si cancellano mai: si annullano con un motivo (trigger nel database).
 */
export const clinicalEntry = pgTable(
  'clinical_entry',
  {
    id: uuid().primaryKey().defaultRandom(),
    patientId: uuid()
      .notNull()
      .references(() => patient.id),
    kind: clinicalEntryKind().notNull(),
    occurredOn: date().notNull(),
    authorUserId: uuid()
      .notNull()
      .references(() => appUser.id),
    notes: text(),
    /** Visibile solo al medico. */
    reserved: boolean().notNull().default(false),
    /** Oscurato su richiesta del paziente (privacy, Fascicolo). */
    obscured: boolean().notNull().default(false),
    /** Promemoria collegato alla voce: la data la sceglie il medico (scadenzario di Oggi, D314). */
    reminderOn: date(),
    /**
     * Promemoria segnato come fatto dal medico (D314): esce dallo scadenzario di Oggi e resta sulla
     * voce, con il giorno. Una data nuova lo riapre.
     */
    reminderDoneAt: timestamp({ withTimezone: true }),
    reminderDoneBy: uuid().references(() => appUser.id),
    /**
     * I problemi del paziente a cui la voce si riferisce, scelti dal medico (D315): con loro la
     * cronologia si filtra e si ordina per problema e per diagnosi. Sono voci di tipo «problem»
     * dello stesso paziente: lo controlla il servizio. Un problema non si collega a sé stesso.
     */
    linkedProblemIds: uuid().array().notNull().default([]),
    status: entryStatus().notNull().default('active'),
    annulledAt: timestamp({ withTimezone: true }),
    annulledBy: uuid().references(() => appUser.id),
    annulReason: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.patientId, t.occurredOn)],
);

/**
 * La nota del paziente (D315): un testo unico, con l'evidenza, che il medico aggiorna. Ogni
 * salvataggio è una versione nuova; le versioni non si cambiano e non si cancellano (trigger nel
 * database), così si vede sempre chi ha scritto che cosa e quando. L'ultima è la nota di oggi; un
 * testo vuoto vuol dire che la nota è stata tolta.
 */
export const patientNote = pgTable(
  'patient_note',
  {
    id: uuid().primaryKey().defaultRandom(),
    /**
     * L'ordine delle versioni, dato dal database: l'ultima è la nota di oggi. Non l'ora, che è
     * uguale per le versioni scritte nella stessa transazione (dimostrazione, importazioni).
     */
    seq: bigint({ mode: 'number' }).notNull().generatedAlwaysAsIdentity(),
    patientId: uuid()
      .notNull()
      .references(() => patient.id),
    text: text().notNull(),
    authorUserId: uuid()
      .notNull()
      .references(() => appUser.id),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.patientId, t.seq)],
);

const entryRef = () =>
  uuid()
    .primaryKey()
    .references(() => clinicalEntry.id);

/**
 * Stato del problema (D313): i quattro stati nuovi si aggiungono in fondo all'elenco del database;
 * l'ordine in cui il medico li sceglie è quello del dominio (PROBLEM_STATUSES).
 */
export const problemState = pgEnum('problem_state', [
  'active',
  'resolved',
  'suspected',
  'recurrent',
  'intermittent',
  'inactive',
]);
/** Che cosa è il problema per il Profilo Sanitario Sintetico (DM 27/6/2025, allegato 1). */
export const problemCategory = pgEnum('problem_category', [
  'diagnosis',
  'missing_organ',
  'transplant',
  'malformation',
]);

/**
 * Problema o diagnosi, in ICD-9-CM o in ICD-10-IM (D311). Gli organi mancanti hanno il codice
 * del dizionario ufficiale «Organi mancanti» (ICD-10), come vuole il Profilo (tappa 11).
 */
export const problemDetail = pgTable('problem_detail', {
  entryId: entryRef(),
  icdCode: text(),
  icdSystem: text().notNull().default('ICD-9-CM'),
  /**
   * Con ICD-10-IM: il codice ICD-9-CM che il medico ha scelto per Profilo Sanitario Sintetico, SIAP
   * e certificati, che vogliono ancora ICD-9-CM (D311). Vuoto per gli altri problemi.
   */
  icd9OutputCode: text(),
  description: text().notNull(),
  state: problemState().notNull().default('active'),
  onsetOn: date(),
  resolvedOn: date(),
  /** Quesito diagnostico ancora aperto. */
  openQuestion: boolean().notNull().default(false),
  /** Patologia cronica: entra nel Profilo Sanitario Sintetico (dato obbligatorio). */
  chronic: boolean().notNull().default(false),
  category: problemCategory().notNull().default('diagnosis'),
});

export const contactType = pgEnum('contact_type', ['office', 'home', 'phone', 'televisit']);

/** Nota del diario clinico, per tipo di contatto. */
export const diaryDetail = pgTable('diary_detail', {
  entryId: entryRef(),
  contactType: contactType().notNull(),
  text: text().notNull(),
});

/** Una voce da rendicontare di un accesso a domicilio, com'era nel catalogo quel giorno (D353). */
export interface HomeVisitItem {
  codice: string;
  descrizione: string;
  /** In euro, con due decimali; vuoto se l'atto non lo dice. */
  compenso: string | null;
  fonte: string;
}

/**
 * Accesso a domicilio (requisiti, «Accessi domiciliari»; D353): la nota del diario con il contatto
 * «a domicilio» porta l'ora di inizio e di fine, il tipo di assistenza e le voci da rendicontare.
 * Voci e compensi vengono dal catalogo in uso quando l'accesso si registra e restano com'erano
 * anche quando il catalogo cambia. Le attività svolte sono il testo della nota.
 */
export const homeVisitDetail = pgTable(
  'home_visit_detail',
  {
    entryId: entryRef(),
    /** Archivio del medico: il riepilogo del mese resta suo anche se il paziente cambia medico. */
    archiveId: uuid()
      .notNull()
      .references(() => archive.id),
    /** Ora di inizio e di fine, HH:MM, nel giorno della voce. */
    startTime: text().notNull(),
    endTime: text().notNull(),
    /** Codice del tipo di assistenza (ADI, ADP…): vuoto per una visita fuori dai programmi. */
    careType: text(),
    careName: text(),
    items: jsonb().$type<HomeVisitItem[]>().notNull().default([]),
    /** Versione del catalogo delle cure domiciliari da cui vengono voci e compensi. */
    catalogVersion: text().notNull(),
  },
  (t) => [index().on(t.archiveId)],
);

/** Parametro o misura: pressione, peso, altezza, BMI, glicemia, saturazione… */
export const measurementDetail = pgTable('measurement_detail', {
  entryId: entryRef(),
  measure: text().notNull(),
  value: numeric().notNull(),
  unit: text().notNull(),
});

export const anamnesisSection = pgEnum('anamnesis_section', [
  'family',
  'physiological',
  'remote_pathological',
  // Dal D316: la patologica prossima (requisito lombardo F1.6).
  'recent_pathological',
  'pregnancies',
]);

export const anamnesisDetail = pgTable('anamnesis_detail', {
  entryId: entryRef(),
  section: anamnesisSection().notNull(),
  text: text().notNull(),
  /** Anamnesi familiare: parente (codice RoleCode HL7), patologia in ICD-9-CM, età all'esordio. */
  relativeCode: text(),
  icdCode: text(),
  onsetAge: integer(),
});

export const allergyKind = pgEnum('allergy_kind', ['allergy', 'intolerance']);
export const allergyAgent = pgEnum('allergy_agent', [
  'drug',
  'food',
  'hymenoptera_venom',
  'environment',
  'other',
]);
export const allergyCriticality = pgEnum('allergy_criticality', ['low', 'moderate', 'high']);

/** Allergia o reazione avversa: sempre visibile in testata. */
export const allergyDetail = pgTable('allergy_detail', {
  entryId: entryRef(),
  substance: text().notNull(),
  reaction: text(),
  drugRelated: boolean().notNull().default(false),
  // Per il Profilo Sanitario Sintetico (tappa 11)
  kind: allergyKind().notNull().default('allergy'),
  agentCategory: allergyAgent(),
  /** Codice dell'agente: AIC o ATC per i farmaci, dizionario ufficiale degli allergeni. */
  agentCode: text(),
  agentSystem: text(),
  criticality: allergyCriticality(),
  /** Allergia ancora attiva; una non più attiva resta nello storico. */
  active: boolean().notNull().default(true),
});

/** Fumo come lo chiede il SIAP: sì, no, non noto (D284). */
export const smokingStatus = pgEnum('smoking_status', ['yes', 'no', 'unknown']);

/** Stili di vita e fattori di rischio: fumo, alcol, attività fisica. */
export const riskFactorDetail = pgTable('risk_factor_detail', {
  entryId: entryRef(),
  factor: text().notNull(),
  value: text().notNull(),
  /** Per il fumo, il valore codificato (D284); vuoto per gli altri fattori e le voci di prima. */
  smokingStatus: smokingStatus(),
});

/** Capacità motoria (Profilo Sanitario Sintetico): codice del dizionario ufficiale. */
export const functionalStatusDetail = pgTable('functional_status_detail', {
  entryId: entryRef(),
  motorCapacity: text().notNull(),
});

/** Esame obiettivo e valutazioni, comprese le schede UVG. */
export const examinationDetail = pgTable(
  'examination_detail',
  {
    entryId: entryRef(),
    text: text().notNull(),
    scale: text(),
    score: text(),
    /**
     * Una scala del catalogo compilata dal medico (D383, D390): la chiave e la versione della scala
     * e le risposte scelte, voce per voce. Il totale è in `score`, scritto dal medico; il testo
     * della voce riporta le risposte con i punti della fonte, per la stampa e l'esportazione.
     */
    scaleKey: text(),
    scaleVersion: text(),
    answers: jsonb().$type<Record<string, string>>(),
  },
  (t) => [
    check(
      'examination_detail_scale_form',
      sql`num_nonnulls(${t.scaleKey}, ${t.scaleVersion}, ${t.answers}) in (0, 3)
        and (${t.scaleKey} is null or (${t.scale} is not null and ${t.score} ~ '^[0-9]{1,3}$'))
        and (${t.answers} is null or jsonb_typeof(${t.answers}) = 'object')`,
    ),
  ],
);

/** Vaccinazione con lotto. */
export const vaccinationDetail = pgTable(
  'vaccination_detail',
  {
    entryId: entryRef(),
    vaccine: text().notNull(),
    lot: text(),
    doseNumber: integer(),
    campaign: text(),
    /**
     * Il vaccino scelto dalla banca dati dei farmaci (D310): AIC della confezione e ATC, che il
     * Profilo scrive come codice e traduzione. Senza, il vaccino è il nome scritto in cartella.
     */
    aicCode: text(),
    atcCode: text(),
    /**
     * Archivio del medico quando ha vaccinato (D354): l'elenco dei vaccinati della stagione resta
     * suo anche se il paziente cambia medico. Vuoto per le vaccinazioni scritte prima.
     */
    archiveId: uuid().references(() => archive.id),
    /** Stagione antinfluenzale, «2026-2027», e categoria del catalogo scelta dal medico (D354). */
    influenzaSeason: text(),
    riskCategory: text(),
  },
  (t) => [
    index().on(t.archiveId, t.influenzaSeason),
    check('vaccination_detail_influenza_season', sql`${t.influenzaSeason} ~ '^[0-9]{4}-[0-9]{4}$'`),
    check(
      'vaccination_detail_risk_category',
      sql`${t.riskCategory} IS NULL OR (${t.influenzaSeason} IS NOT NULL AND ${t.riskCategory} ~ '^[A-Z][A-Z0-9-]*$')`,
    ),
  ],
);

/** Risultato di laboratorio come valore strutturato. */
export const labResultDetail = pgTable('lab_result_detail', {
  entryId: entryRef(),
  analyte: text().notNull(),
  value: text().notNull(),
  unit: text(),
  referenceLow: text(),
  referenceHigh: text(),
  referenceText: text(),
  serviceCode: text(),
  /** L'esame nel dizionario LOINC del Ministero, con la sua descrizione di allora (D310). */
  loincCode: text(),
  loincDescription: text(),
});

/**
 * I numeri della storia ostetrica di un'anamnesi «Gravidanze e parto» (D310): un codice LOINC del
 * value set della guida per riga, con il numero che il medico ha scritto.
 */
export const anamnesisCount = pgTable(
  'anamnesis_count',
  {
    entryId: uuid()
      .notNull()
      .references(() => clinicalEntry.id),
    code: text().notNull(),
    value: smallint().notNull(),
  },
  (t) => [primaryKey({ columns: [t.entryId, t.code] })],
);

/* Le sezioni del Profilo che mancavano al caso 476 (D309) -------------------------------------- */

/**
 * Protesi, impianto o ausilio: il codice della Classificazione Nazionale dei Dispositivi medici
 * (CND) con la sua descrizione, il testo del medico, la data di impianto o di fornitura se si sa.
 */
export const deviceDetail = pgTable('device_detail', {
  entryId: entryRef(),
  cndCode: text().notNull(),
  cndDescription: text().notNull(),
  description: text(),
  suppliedOn: date(),
});

/** Stato di un atto come nel Profilo (ActStatus): in corso, concluso, interrotto, sospeso. */
export const actState = pgEnum('act_state', ['active', 'completed', 'aborted', 'suspended']);

/** Tipo di visita o di ricovero, dal dizionario del Ministero (EncounterCode_PSSIT). */
export const encounterDetail = pgTable('encounter_detail', {
  entryId: entryRef(),
  typeCode: text().notNull(),
  typeDescription: text().notNull(),
  facility: text(),
  endedOn: date(),
  reason: text(),
});

/**
 * Intervento o procedura già fatti: il codice ICD-9-CM della procedura se il medico lo sceglie,
 * la descrizione, le date, la diagnosi che l'ha motivata e la visita o il ricovero in cui è
 * avvenuta, se registrati.
 */
export const procedureDetail = pgTable('procedure_detail', {
  entryId: entryRef(),
  code: text(),
  description: text().notNull(),
  state: actState().notNull().default('completed'),
  endedOn: date(),
  reasonCode: text(),
  reasonDescription: text(),
  encounterEntryId: uuid().references(() => clinicalEntry.id),
  facility: text(),
});

/** Che cosa prevede un'attività del piano di cura. */
export const carePlanActivity = pgEnum('care_plan_activity', [
  'medication',
  'encounter',
  'procedure',
  // L'esame da fare, con il codice LOINC (D310).
  'exam',
]);

/**
 * Attività del piano di cura, ancora da fare: una terapia o una vaccinazione (AIC e ATC), una
 * visita o un ricovero (tipo dal dizionario del Ministero), un intervento o una procedura
 * (ICD-9-CM). Esce dal piano quando è fatta (`doneOn`) o se la voce si annulla.
 */
export const carePlanDetail = pgTable('care_plan_detail', {
  entryId: entryRef(),
  activity: carePlanActivity().notNull(),
  code: text(),
  codeDescription: text(),
  /** Per i farmaci e i vaccini: AIC in `code`, ATC qui. */
  atcCode: text(),
  description: text().notNull(),
  plannedFrom: date().notNull(),
  plannedTo: date(),
  doneOn: date(),
});

/** Assenso o dissenso alla donazione degli organi. */
export const organDonationChoice = pgEnum('organ_donation_choice', ['consent', 'refusal']);

/** Dichiarazione sulla donazione degli organi: vale l'ultima non annullata. */
export const organDonationDetail = pgTable('organ_donation_detail', {
  entryId: entryRef(),
  choice: organDonationChoice().notNull(),
  /** Dove l'ha espressa: in Comune, all'ASL, a un'associazione, al medico. */
  declaredWhere: text(),
});

/**
 * Appartenenza a una rete di patologia: la rete dal catalogo del pacchetto della regione (codice
 * e sistema di codifica), o il solo nome finché la regione non dà il catalogo; dal, stato, al.
 */
export const diseaseNetworkDetail = pgTable('disease_network_detail', {
  entryId: entryRef(),
  networkCode: text(),
  networkCodeSystem: text(),
  networkName: text().notNull(),
  /** Inizio dell'appartenenza; null se non si sa. */
  joinedOn: date(),
  state: actState().notNull().default('active'),
  leftOn: date(),
});

/** Programma, test ed esito di uno screening oncologico (D420). */
export const screeningProgram = pgEnum('screening_program', ['breast', 'cervix', 'colorectal']);
export const screeningTest = pgEnum('screening_test', [
  'mammography',
  'hpv_test',
  'pap_test',
  'fecal_occult_blood',
  'sigmoidoscopy',
  'follow_up',
]);
export const screeningResult = pgEnum('screening_result', ['negative', 'positive', 'inadequate']);

/**
 * Screening oncologico fatto (D420): la data della voce è quella del test. L'esito è quello del
 * referto, scritto dal medico; manca finché il referto non c'è.
 */
export const screeningDetail = pgTable('screening_detail', {
  entryId: entryRef(),
  program: screeningProgram().notNull(),
  test: screeningTest().notNull(),
  /** Il nome dell'esame, per l'approfondimento (colposcopia, colonscopia, ecografia…). */
  testName: text(),
  result: screeningResult(),
});

/** Tipo di assicurato e settore, come nei certificati dell'INAIL (D420). */
export const workInsuredKind = pgEnum('work_insured_kind', ['employee', 'self_employed', 'other']);
export const workSector = pgEnum('work_sector', [
  'agriculture',
  'industry',
  'crafts',
  'services',
  'public_administration',
]);

/**
 * Un'attività lavorativa del paziente (D420), con i campi dei certificati dell'INAIL; le
 * esposizioni sono il rischio del certificato di malattia professionale.
 */
export const workDetail = pgTable('work_detail', {
  entryId: entryRef(),
  /** Cognome e nome o ragione sociale del datore di lavoro; per l'autonomo, l'attività. */
  employer: text().notNull(),
  startedOn: date(),
  endedOn: date(),
  insuredKind: workInsuredKind().notNull(),
  insuredOther: text(),
  street: text(),
  streetNumber: text(),
  postalCode: text(),
  /** Comune della sede: codice ISTAT delle tabelle dell'INAIL. */
  istatCode: text(),
  sector: workSector(),
  subsector: text(),
  task: text(),
  exposures: text(),
});

/** DAT espresse (anche rinnovate o modificate) o revocate (L. 219/2017, art. 4; D421). */
export const advanceDirectiveAct = pgEnum('advance_directive_act', ['expressed', 'revoked']);
/** La forma delle DAT (art. 4, c. 6 e 7). */
export const advanceDirectiveForm = pgEnum('advance_directive_form', [
  'public_deed',
  'authenticated_private_deed',
  'civil_registry',
  'health_facility',
  'video',
  'verbal_revocation',
]);

/**
 * Disposizioni anticipate di trattamento (D421): che ci sono, in che forma, dove si trovano, il
 * fiduciario; la copia, se il paziente la dà, è un allegato della voce. Vale l'ultima non
 * annullata. Il testo delle volontà resta nel documento.
 */
export const advanceDirectiveDetail = pgTable('advance_directive_detail', {
  entryId: entryRef(),
  act: advanceDirectiveAct().notNull(),
  form: advanceDirectiveForm().notNull(),
  /** Dove si trovano (art. 4, c. 7): comune, notaio, struttura, banca dati nazionale. */
  whereKept: text(),
  fiduciaryLastName: text(),
  fiduciaryFirstName: text(),
  fiduciaryPhone: text(),
  fiduciaryEmail: text(),
  /** Il fiduciario ha accettato la nomina, con la firma delle DAT o con un atto successivo (c. 2). */
  fiduciaryAccepted: boolean().notNull().default(false),
});

export const informedConsentOutcome = pgEnum('informed_consent_outcome', [
  'accepted',
  'refused',
  'revoked',
]);
export const informedConsentMode = pgEnum('informed_consent_mode', ['written', 'video', 'device']);

/**
 * Consenso informato a un accertamento o a un trattamento (L. 219/2017, art. 1, c. 3–5; D421):
 * accettazione, rifiuto o revoca, come è documentato, chi l'ha espresso se non il paziente, la
 * rinuncia alle informazioni, la procedura della cartella a cui si riferisce. Il documento
 * firmato è un allegato della voce.
 */
export const informedConsentDetail = pgTable('informed_consent_detail', {
  entryId: entryRef(),
  treatment: text().notNull(),
  outcome: informedConsentOutcome().notNull(),
  mode: informedConsentMode().notNull(),
  /** Chi l'ha espresso, se non il paziente: chi lo rappresenta o chi lui ha incaricato. */
  expressedBy: text(),
  /** Il paziente ha rifiutato, in tutto o in parte, di ricevere le informazioni (c. 3). */
  informationWaived: boolean().notNull().default(false),
  procedureEntryId: uuid().references(() => clinicalEntry.id),
});

/** Da dove vengono le glicemie del paziente (D424): il suo diario, il glucometro, il file. */
export const glucoseSource = pgEnum('glucose_source', ['diary', 'device', 'file']);

/** Un valore delle glicemie del paziente come sta nella voce (D424): il momento con il codice. */
export interface GlucoseDiaryReading {
  /** Il giorno, AAAA-MM-GG. */
  on: string;
  /** L'ora, hh:mm, se c'è. */
  at: string | null;
  /** Il momento della giornata: before_breakfast, …, unspecified. */
  moment: string;
  /** Il valore con il punto, come l'ha letto il controllo di forma. */
  value: string;
  unit: string;
}

/**
 * Glicemie del glucometro del paziente (D385, D424): un gruppo di valori che il paziente porta,
 * scritti sul suo diario, letti sul glucometro o dal file che il glucometro esporta, con il nome del
 * glucometro se il medico lo scrive. Il programma li registra come sono: nessun giudizio sui
 * valori (regola 3). Da 1 a 1000 valori per voce.
 */
export const glucoseDiaryDetail = pgTable(
  'glucose_diary_detail',
  {
    entryId: entryRef(),
    source: glucoseSource().notNull(),
    device: text(),
    readings: jsonb().$type<GlucoseDiaryReading[]>().notNull(),
  },
  (t) => [
    check(
      'glucose_diary_detail_readings',
      // Con CASE: jsonb_array_length di un valore che non è un elenco è un errore, e l'ordine dei
      // termini di AND non è garantito.
      sql`CASE WHEN jsonb_typeof(${t.readings}) = 'array' THEN jsonb_array_length(${t.readings}) BETWEEN 1 AND 1000 ELSE false END`,
    ),
  ],
);

/** Referto (esami strumentali, specialistica): il file è un allegato. */
export const reportDetail = pgTable('report_detail', {
  entryId: entryRef(),
  title: text().notNull(),
  facility: text(),
});
