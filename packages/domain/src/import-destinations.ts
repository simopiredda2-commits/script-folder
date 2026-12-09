import {
  ACT_STATE_LABELS,
  ANAMNESIS_LABELS,
  ANAMNESIS_SECTIONS,
  CONTACT_LABELS,
  CONTACT_TYPES,
  MEASURES,
  PREGNANCY_COUNTS,
  PROBLEM_STATUSES,
  PROCEDURE_STATES,
  SCREENING_PROGRAM_LABELS,
  SCREENING_PROGRAMS,
  SCREENING_RESULT_LABELS,
  SCREENING_RESULTS,
  SCREENING_TEST_LABELS,
  SCREENING_TESTS,
  ADVANCE_DIRECTIVE_ACT_LABELS,
  ADVANCE_DIRECTIVE_ACTS,
  ADVANCE_DIRECTIVE_FORM_LABELS,
  ADVANCE_DIRECTIVE_FORMS,
  INFORMED_CONSENT_MODE_LABELS,
  INFORMED_CONSENT_MODES,
  INFORMED_CONSENT_OUTCOME_LABELS,
  INFORMED_CONSENT_OUTCOMES,
  ANTICOAGULANT_DOSE_UNIT_LABELS,
  ANTICOAGULANT_DOSE_UNITS,
  INR_SOURCE_LABELS,
  INR_SOURCES,
} from './clinical';
import { GLUCOSE_DEVICE_MAX, GLUCOSE_SOURCE_LABELS, GLUCOSE_SOURCES } from './glucose';
import {
  INSURED_KIND_LABELS,
  INSURED_KINDS,
  WORK_SECTOR_LABELS,
  WORK_SECTORS,
} from './occupational-disease';
import { WORK_INJURY_LIMITS } from './work-injury';
import { PATIENT_STATUSES, REMINDER_CHANNELS } from './patient-registry';
import {
  DIAGNOSIS_CLASSIFICATIONS,
  ALLERGY_AGENT_LABELS,
  ALLERGY_AGENTS,
  MOTOR_CAPACITIES,
  PROBLEM_CATEGORIES,
  PROBLEM_CATEGORY_LABELS,
  RELATIVES,
} from './pss';

/**
 * Destinazioni dell'importazione da altri programmi (tappa 15): i menu della cartella in cui
 * possono andare i dati di un file, con i campi di ciascuno. È il catalogo che il medico vede
 * quando smista le colonne del suo file. I controlli veri sono quelli dell'inserimento a mano
 * (`apps/api/src/import/destinations.ts` li chiama): qui ci sono nomi, tipi, obbligatori e i
 * nomi di colonna più comuni, solo per suggerire. Un suggerimento non decide mai da solo.
 *
 * Il programma d'origine non si nomina e non si analizza (regola 2, D142, D147): i sinonimi sono
 * parole generiche dell'italiano e dell'inglese, non intestazioni prese da un altro programma.
 */

/** Tipo del valore di un campo: decide la trasformazione proposta. */
export type ImportFieldKind =
  'text' | 'date' | 'number' | 'integer' | 'boolean' | 'choice' | 'fiscalCode' | 'code';

export interface ImportChoice {
  key: string;
  label: string;
  /** Altri modi comuni di scrivere lo stesso valore (oltre a chiave ed etichetta). */
  aliases?: readonly string[];
}

export interface ImportField {
  /** Nome del campo come nelle API (italiano). */
  key: string;
  label: string;
  kind: ImportFieldKind;
  required?: boolean;
  /** Lunghezza massima dei testi, come nel validatore. */
  max?: number;
  /** Valori ammessi (per `choice`). */
  choices?: readonly ImportChoice[];
  /** Codici numerici a lunghezza fissa: zeri iniziali persi da un foglio di calcolo (AIC, CAP). */
  digits?: number;
  /** Nomi di colonna frequenti, già normalizzati (`normalizeHeaderName`). */
  synonyms: readonly string[];
  hint?: string;
}

export const IMPORT_DESTINATION_KEYS = [
  'pazienti',
  'esenzioni',
  'scelte',
  'nucleo',
  'problemi',
  'allergie',
  'diario',
  'anamnesi',
  'stili_di_vita',
  'esame_obiettivo',
  'capacita_motoria',
  'parametri',
  'vaccinazioni',
  'esami_laboratorio',
  'terapie',
  // I piani terapeutici di un'altra cartella, per esempio stampata (D379).
  'piani_terapeutici',
  'ricette_passate',
  // Le voci delle sezioni del Profilo che mancavano al caso 476 (D309), dal Profilo in CDA2 (D322).
  'protesi',
  'interventi',
  'visite_ricoveri',
  // Le prestazioni aggiuntive fatte con un altro programma (D287, D364).
  'prestazioni_aggiuntive',
  // Dati nuovi fuori dal dispositivo medico (D385, D420).
  'screening',
  'lavoro',
  // Volontà del paziente e consenso informato (D385, D421).
  'dat',
  'consenso_informato',
  // Diario della terapia anticoagulante orale (D385, D422).
  'tao',
  // Glicemie del glucometro del paziente (D385, D424).
  'glicemie',
] as const;
export type ImportDestinationKey = (typeof IMPORT_DESTINATION_KEYS)[number];

export interface ImportDestination {
  key: ImportDestinationKey;
  label: string;
  /** Dove compaiono i dati nella cartella. */
  menu: string;
  /** Ordine di scrittura: prima i pazienti, poi i problemi (indicazioni), poi il resto. */
  order: number;
  /**
   * Il campo che in una cartella stampata è il testo della voce, cioè la sua prima parte (D388): la
   * colonna «Testo» del lettore dei documenti si propone per questo campo, se nessun'altra colonna
   * l'ha preso. Non conta per scegliere la destinazione, che resta dai nomi delle colonne.
   */
  mainField?: string;
  /**
   * Altri nomi di foglio, normalizzati, che indicano questa destinazione oltre al suo nome (D388):
   * il titolo di una sezione di una cartella stampata diventa il nome del foglio.
   */
  sheetNames?: readonly string[];
  fields: readonly ImportField[];
  /**
   * Campi che riconoscono la stessa voce in due importazioni, quando il file non ha un
   * identificativo d'origine (insieme al codice fiscale del paziente).
   */
  naturalKey: readonly string[];
  /** Spiegazione breve per il medico. */
  notes: string;
}

/** Nome di colonna confrontabile: minuscolo, senza accenti, solo lettere e cifre. */
export function normalizeHeaderName(header: string): string {
  return header
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

const choicesOf = <K extends string>(keys: readonly K[], labels: Record<K, string>) =>
  keys.map((key) => ({ key, label: labels[key] }));

/** Codice fiscale del paziente: la chiave dell'abbinamento in ogni destinazione. */
const patientKey: ImportField = {
  key: 'codiceFiscale',
  label: 'Codice fiscale del paziente',
  kind: 'fiscalCode',
  required: true,
  synonyms: ['codicefiscale', 'cf', 'codfisc', 'codfiscale', 'codicefiscalepaziente', 'fiscalcode'],
  hint: 'Abbina la riga al paziente dell’archivio: il paziente dev’esserci già o arrivare nella stessa importazione.',
};

/**
 * Senza codice fiscale (D379): cognome e nome, con la data di nascita, trovano il paziente già in
 * archivio, se ne corrisponde uno solo. Un paziente nuovo non si crea così.
 */
const patientName: ImportField = {
  key: 'pazienteNominativo',
  label: 'Cognome e nome del paziente (se manca il codice fiscale)',
  kind: 'text',
  max: 200,
  synonyms: [
    'pazientenominativo',
    'nominativo',
    'cognomenome',
    'cognomeenome',
    'nomecognome',
    'nomeecognome',
  ],
  hint: 'Solo se il file non ha il codice fiscale: con la data di nascita trova il paziente già in archivio, se ne corrisponde uno solo. Cognome e nome in qualsiasi ordine.',
};

const patientBirth: ImportField = {
  key: 'pazienteNascita',
  label: 'Data di nascita del paziente (se manca il codice fiscale)',
  kind: 'date',
  synonyms: ['pazientedatadinascita', 'datadinascitapaziente', 'datanascitapaziente'],
  hint: 'Con cognome e nome, quando il file non ha il codice fiscale.',
};

/** Identificativo della riga nel programma d'origine, se il file lo ha: evita i doppioni. */
const sourceId: ImportField = {
  key: 'idOrigine',
  label: 'Identificativo nel programma d’origine',
  kind: 'text',
  max: 100,
  synonyms: ['id', 'idorigine', 'identificativo', 'codiceinterno', 'progressivo'],
  hint: 'Facoltativo. Se c’è, una seconda importazione dello stesso dato non lo duplica anche se il testo è cambiato.',
};

const yesNo = (key: string, label: string, synonyms: string[], hint?: string): ImportField => ({
  key,
  label,
  kind: 'boolean',
  synonyms,
  ...(hint ? { hint } : {}),
});

const entryDate: ImportField = {
  key: 'data',
  label: 'Data della voce',
  kind: 'date',
  required: true,
  synonyms: ['data', 'datavoce', 'datavisita', 'dataregistrazione', 'del', 'date'],
  hint: 'La data clinica del file. Una riga senza data non entra: non prende la data dell’importazione.',
};

/** Campi comuni delle voci cliniche (newEntryBody): note, riservata, oscurata. */
const entryCommon: ImportField[] = [
  {
    key: 'note',
    label: 'Note',
    kind: 'text',
    max: 2000,
    synonyms: ['note', 'annotazioni', 'notes'],
  },
  yesNo('riservata', 'Riservata (visibile solo al medico)', ['riservata', 'riservato']),
  // L'oscuramento: fuori dal Fascicolo e dall'AFT (D116).
  yesNo(
    'oscurata',
    'Oscurata su richiesta del paziente',
    ['oscurata', 'oscurato', 'oscuramento'],
    'Non va nel Fascicolo né ai colleghi dell’AFT.',
  ),
];

const SEX_CHOICES = [
  { key: 'M', label: 'Maschile', aliases: ['maschio', 'uomo'] },
  { key: 'F', label: 'Femminile', aliases: ['femmina', 'donna'] },
] as const;

const DESTINATIONS: readonly ImportDestination[] = [
  {
    key: 'pazienti',
    label: 'Pazienti: anagrafica e dati amministrativi',
    menu: 'Pannello amministrativo del paziente (anagrafica, dati SSN, recapiti, lavoro, stato, promemoria)',
    order: 1,
    sheetNames: ['intestazione', 'anagrafica'],
    naturalKey: ['codiceFiscale'],
    notes:
      'Un paziente nuovo entra nell’archivio del titolare. Se c’è già (stesso codice fiscale), si completano solo i campi vuoti: nulla di quanto c’è in cartella viene sovrascritto.',
    fields: [
      { ...patientKey, label: 'Codice fiscale', hint: undefined },
      {
        key: 'cognome',
        label: 'Cognome',
        kind: 'text',
        required: true,
        max: 100,
        synonyms: ['cognome', 'surname', 'lastname'],
      },
      {
        key: 'nome',
        label: 'Nome',
        kind: 'text',
        required: true,
        max: 100,
        synonyms: ['nome', 'name', 'firstname'],
      },
      {
        key: 'sesso',
        label: 'Sesso',
        kind: 'choice',
        required: true,
        choices: SEX_CHOICES,
        synonyms: ['sesso', 'sex', 'genere'],
      },
      {
        key: 'nascita',
        label: 'Data di nascita',
        kind: 'date',
        required: true,
        synonyms: [
          'datanascita',
          'datadinascita',
          'nascita',
          'natoil',
          'birthdate',
          'dob',
          'pazientedatadinascita',
        ],
      },
      {
        key: 'luogoNascitaCodice',
        label: 'Codice catastale del luogo di nascita',
        kind: 'code',
        synonyms: ['codicecatastale', 'codicecomunenascita', 'belfiore', 'codiceluogonascita'],
      },
      {
        key: 'luogoNascita',
        label: 'Luogo di nascita',
        kind: 'text',
        max: 100,
        synonyms: [
          'luogonascita',
          'luogodinascita',
          'comunenascita',
          'comunedinascita',
          'natoa',
          'pazienteluogodinascita',
        ],
      },
      {
        key: 'telefono',
        label: 'Telefono',
        kind: 'text',
        max: 40,
        synonyms: ['telefono', 'tel', 'cellulare', 'cell', 'phone', 'recapitotelefonico'],
      },
      { key: 'email', label: 'Email', kind: 'text', synonyms: ['email', 'mail', 'posta'] },
      {
        key: 'residenzaVia',
        label: 'Residenza: via',
        kind: 'text',
        max: 200,
        synonyms: ['indirizzo', 'via', 'indirizzoresidenza', 'residenza'],
      },
      {
        key: 'residenzaCivico',
        label: 'Residenza: numero civico',
        kind: 'text',
        max: 20,
        synonyms: ['civico', 'numerocivico', 'ncivico', 'num'],
      },
      {
        key: 'residenzaCap',
        label: 'Residenza: CAP',
        kind: 'code',
        digits: 5,
        synonyms: ['cap', 'capresidenza', 'codicepostale'],
      },
      {
        key: 'residenzaComune',
        label: 'Residenza: comune',
        kind: 'text',
        max: 100,
        synonyms: ['comune', 'comuneresidenza', 'citta', 'localita'],
      },
      {
        key: 'residenzaProvincia',
        label: 'Residenza: provincia (sigla)',
        kind: 'code',
        synonyms: ['provincia', 'prov', 'pr', 'provinciaresidenza'],
      },
      {
        key: 'domicilio',
        label: 'Domicilio, se diverso',
        kind: 'text',
        max: 300,
        synonyms: ['domicilio', 'indirizzodomicilio'],
      },
      { key: 'asl', label: 'ASL', kind: 'text', max: 100, synonyms: ['asl', 'aslassistenza'] },
      { key: 'distretto', label: 'Distretto', kind: 'text', max: 100, synonyms: ['distretto'] },
      {
        key: 'tipoAssistenza',
        label: 'Tipo di assistenza',
        kind: 'text',
        max: 100,
        synonyms: ['tipoassistenza', 'assistenza', 'tipologiaassistito'],
      },
      {
        key: 'stato',
        label: 'Stato del paziente',
        kind: 'choice',
        choices: PATIENT_STATUSES.map((s) => ({ key: s.key, label: s.label })),
        synonyms: ['stato', 'statopaziente', 'status'],
      },
      {
        key: 'decedutoIl',
        label: 'Data del decesso',
        kind: 'date',
        synonyms: ['datadecesso', 'decedutoil', 'decesso'],
      },
      {
        key: 'causaDecesso',
        label: 'Causa del decesso (ICD-9-CM)',
        kind: 'code',
        synonyms: ['causadecesso'],
      },
      {
        key: 'tesseraTeam',
        label: 'Tessera europea (TEAM)',
        kind: 'text',
        max: 40,
        synonyms: ['team', 'tesseraeuropea', 'tesserateam'],
      },
      {
        key: 'enteEstero',
        label: 'Ente estero',
        kind: 'text',
        max: 200,
        synonyms: ['enteestero', 'istituzioneestera'],
      },
      {
        key: 'professione',
        label: 'Professione',
        kind: 'text',
        max: 200,
        synonyms: ['professione', 'occupazione', 'lavoro', 'occupation'],
      },
      {
        key: 'condizioneProfessionale',
        label: 'Condizione professionale',
        kind: 'text',
        max: 100,
        synonyms: ['condizioneprofessionale'],
      },
      {
        key: 'emailDatoreLavoro',
        label: 'Email del datore di lavoro',
        kind: 'text',
        synonyms: ['emaildatore', 'emaildatoredilavoro', 'maildatore'],
      },
      {
        key: 'canalePromemoria',
        label: 'Canale del promemoria della ricetta',
        kind: 'choice',
        choices: REMINDER_CHANNELS.map((c) => ({ key: c.key, label: c.label })),
        synonyms: ['canalepromemoria', 'canale'],
      },
      {
        key: 'recapitoPromemoria',
        label: 'Recapito per il promemoria',
        kind: 'text',
        max: 200,
        synonyms: ['recapitopromemoria'],
      },
      {
        key: 'canaleSceltoIl',
        label: 'Data della scelta del canale',
        kind: 'date',
        synonyms: ['canalesceltoil', 'datasceltacanale'],
      },
    ],
  },
  {
    key: 'esenzioni',
    label: 'Esenzioni',
    menu: 'Pannello amministrativo del paziente › Esenzioni',
    order: 2,
    mainField: 'codice',
    naturalKey: ['codice', 'dal'],
    notes:
      'Un’esenzione importata vale subito nei controlli delle ricette (R9, R17): controlla codici e date.',
    fields: [
      patientKey,
      {
        key: 'codice',
        label: 'Codice dell’esenzione',
        kind: 'code',
        required: true,
        synonyms: ['codice', 'codiceesenzione', 'esenzione', 'codesenzione'],
      },
      {
        key: 'dal',
        label: 'Valida dal',
        kind: 'date',
        required: true,
        synonyms: ['dal', 'datainizio', 'inizio', 'validadal', 'validodal', 'inizioval'],
      },
      {
        key: 'al',
        label: 'Valida fino al',
        kind: 'date',
        synonyms: ['al', 'datafine', 'fine', 'scadenza', 'validafinoal', 'finoal'],
      },
      {
        key: 'codiceRicetta',
        label: 'Codice da riportare in ricetta',
        kind: 'code',
        synonyms: ['codicericetta', 'codiceinricetta'],
      },
      sourceId,
    ],
  },
  {
    key: 'scelte',
    label: 'Scelta del medico',
    menu: 'Pannello amministrativo del paziente › Scelta del medico',
    order: 3,
    naturalKey: ['dal'],
    notes:
      'La scelta importata è del titolare che importa: il programma conosce solo i medici dello studio. Una scelta che vale in un periodo già coperto da un’altra scelta in cartella si scarta.',
    fields: [
      patientKey,
      {
        key: 'dal',
        label: 'Data della scelta',
        kind: 'date',
        required: true,
        synonyms: ['datascelta', 'scelta', 'sceltadal', 'dal', 'datainizio', 'inizio'],
      },
      {
        key: 'scadenza',
        label: 'Scadenza della scelta',
        kind: 'date',
        synonyms: ['scadenza', 'datascadenza', 'scadenzascelta', 'sceltafinoal'],
      },
      {
        key: 'cessataIl',
        label: 'Cessata il (revoca)',
        kind: 'date',
        synonyms: ['revoca', 'datarevoca', 'cessazione', 'datacessazione', 'cessatail'],
      },
      {
        key: 'motivoCessazione',
        label: 'Motivo della cessazione',
        kind: 'text',
        max: 300,
        synonyms: ['motivorevoca', 'motivocessazione', 'causarevoca'],
      },
      sourceId,
    ],
  },
  {
    key: 'nucleo',
    label: 'Nucleo familiare',
    menu: 'Pannello amministrativo del paziente › Nucleo familiare',
    order: 4,
    naturalKey: ['nucleo'],
    notes:
      'Le righe con lo stesso valore nella colonna del nucleo vanno nello stesso nucleo, anche in importazioni diverse. Un paziente che è già in un nucleo resta nel suo.',
    fields: [
      patientKey,
      {
        key: 'nucleo',
        label: 'Nucleo (codice o nome nel file)',
        kind: 'text',
        required: true,
        max: 100,
        synonyms: [
          'nucleo',
          'nucleofamiliare',
          'codicenucleo',
          'famiglia',
          'codicefamiglia',
          'idfamiglia',
        ],
        hint: 'Lo stesso valore in più righe mette quei pazienti nello stesso nucleo.',
      },
      {
        key: 'nomeNucleo',
        label: 'Etichetta del nucleo',
        kind: 'text',
        max: 100,
        synonyms: ['nomenucleo', 'etichettanucleo', 'nomefamiglia', 'descrizionenucleo'],
        hint: 'Se manca, l’etichetta è il valore della colonna del nucleo.',
      },
    ],
  },
  {
    key: 'problemi',
    label: 'Problemi e diagnosi',
    menu: 'Patologie › Problemi e diagnosi',
    order: 5,
    mainField: 'descrizione',
    naturalKey: ['data', 'descrizione', 'codice'],
    notes:
      'Il codice si controlla nel formato ICD-9-CM (es. 401.9, 250.00, V17.3): codici senza punto o di altre classificazioni non passano. Con la classificazione ICD-10-IM il codice è in quel formato (es. I10, E11.9), con il codice ICD-9-CM per il Profilo e i certificati.',
    fields: [
      patientKey,
      entryDate,
      {
        key: 'descrizione',
        label: 'Descrizione',
        kind: 'text',
        required: true,
        max: 300,
        synonyms: ['descrizione', 'diagnosi', 'problema', 'patologia', 'description'],
      },
      {
        key: 'codice',
        label: 'Codice ICD-9-CM',
        kind: 'code',
        synonyms: ['codice', 'icd', 'icd9', 'icd9cm', 'codicediagnosi', 'codiceicd'],
      },
      // ICD-10-IM (D311): la classificazione del codice e il codice ICD-9-CM per le uscite.
      {
        key: 'classificazione',
        label: 'Classificazione del codice',
        kind: 'choice',
        choices: DIAGNOSIS_CLASSIFICATIONS.map((key) => ({ key, label: key })),
        synonyms: ['classificazione', 'sistemacodifica', 'sistemadicodifica'],
        hint: 'Facoltativo: senza, il codice è in ICD-9-CM.',
      },
      {
        key: 'codiceIcd9',
        label: 'Codice ICD-9-CM per il Profilo e i certificati',
        kind: 'code',
        synonyms: ['codiceicd9uscite', 'codiceicd9perilprofilo', 'codiceperilprofilo'],
        hint: 'Solo con la classificazione ICD-10-IM.',
      },
      {
        key: 'stato',
        label: 'Stato',
        kind: 'choice',
        // I sei stati del problema (D313).
        choices: PROBLEM_STATUSES.map((st) => ({ key: st.key, label: st.label })),
        synonyms: ['stato', 'statoproblema'],
      },
      {
        key: 'dal',
        label: 'Inizio del problema',
        kind: 'date',
        synonyms: ['dal', 'datainizio', 'insorgenza', 'esordio'],
      },
      {
        key: 'risoltoIl',
        label: 'Data di risoluzione',
        kind: 'date',
        synonyms: ['risoltoil', 'datarisoluzione', 'datafine', 'al'],
      },
      yesNo('quesitoAperto', 'Quesito diagnostico aperto', [
        'quesito',
        'quesitoaperto',
        'sospetto',
      ]),
      yesNo('cronico', 'Patologia cronica', ['cronico', 'cronica', 'cronicita']),
      {
        key: 'categoria',
        label: 'Categoria',
        kind: 'choice',
        choices: choicesOf(PROBLEM_CATEGORIES, PROBLEM_CATEGORY_LABELS),
        synonyms: ['categoria'],
      },
      ...entryCommon,
      sourceId,
    ],
  },
  {
    key: 'allergie',
    label: 'Allergie e reazioni avverse',
    menu: 'Cartella › Allergie e reazioni avverse (anche in testata)',
    order: 6,
    mainField: 'sostanza',
    naturalKey: ['sostanza', 'codiceAgente'],
    notes:
      'Le allergie compaiono subito nella testata della cartella. Un’allergia non più attiva si importa come tale.',
    fields: [
      patientKey,
      entryDate,
      {
        key: 'sostanza',
        label: 'Sostanza o agente',
        kind: 'text',
        required: true,
        max: 200,
        synonyms: ['sostanza', 'allergene', 'agente', 'allergia', 'principioattivo'],
      },
      {
        key: 'reazione',
        label: 'Reazione',
        kind: 'text',
        max: 500,
        synonyms: ['reazione', 'manifestazione', 'sintomi'],
      },
      yesNo('daFarmaco', 'Da farmaco', ['dafarmaco', 'farmaco']),
      {
        key: 'natura',
        label: 'Allergia o intolleranza',
        kind: 'choice',
        choices: [
          { key: 'allergia', label: 'Allergia' },
          { key: 'intolleranza', label: 'Intolleranza' },
        ],
        synonyms: ['natura', 'tipo', 'tipoallergia'],
      },
      {
        key: 'agente',
        label: 'Tipo di agente',
        kind: 'choice',
        choices: choicesOf(ALLERGY_AGENTS, ALLERGY_AGENT_LABELS),
        synonyms: ['tipoagente', 'categoriaagente'],
      },
      {
        key: 'codiceAgente',
        label: 'Codice dell’agente (AIC, ATC o allergene)',
        kind: 'code',
        synonyms: ['codiceagente', 'codiceallergene', 'aic', 'atc'],
      },
      {
        key: 'criticita',
        label: 'Criticità',
        kind: 'choice',
        choices: [
          { key: 'bassa', label: 'Bassa' },
          { key: 'moderata', label: 'Moderata' },
          { key: 'alta', label: 'Alta' },
        ],
        synonyms: ['criticita', 'gravita'],
      },
      yesNo('attiva', 'Ancora attiva', ['attiva', 'attivo'], 'Se vuoto, l’allergia è attiva.'),
      ...entryCommon,
      sourceId,
    ],
  },
  {
    key: 'diario',
    label: 'Diario clinico',
    menu: 'Storia clinica › Diario clinico',
    order: 7,
    mainField: 'testo',
    naturalKey: ['data', 'contatto', 'testo'],
    notes:
      'Ogni nota ha il suo tipo di contatto: se il file non lo dice, scegline uno valido per tutte le righe.',
    fields: [
      patientKey,
      entryDate,
      {
        key: 'contatto',
        label: 'Tipo di contatto',
        kind: 'choice',
        required: true,
        choices: choicesOf(CONTACT_TYPES, CONTACT_LABELS),
        synonyms: ['contatto', 'tipocontatto', 'tipovisita', 'modalita'],
      },
      {
        key: 'testo',
        label: 'Testo della nota',
        kind: 'text',
        required: true,
        max: 10000,
        synonyms: ['testo', 'nota', 'diario', 'descrizione', 'contenuto', 'text'],
      },
      ...entryCommon,
      sourceId,
    ],
  },
  {
    key: 'anamnesi',
    label: 'Anamnesi',
    menu: 'Storia clinica › Anamnesi',
    order: 8,
    mainField: 'testo',
    naturalKey: ['data', 'sezione', 'testo'],
    notes: 'Parente, codice ed età all’esordio valgono solo per l’anamnesi familiare.',
    fields: [
      patientKey,
      entryDate,
      {
        key: 'sezione',
        label: 'Sezione',
        kind: 'choice',
        required: true,
        choices: choicesOf(ANAMNESIS_SECTIONS, ANAMNESIS_LABELS),
        synonyms: ['sezione', 'tipoanamnesi', 'tipo'],
      },
      {
        key: 'testo',
        label: 'Testo',
        kind: 'text',
        required: true,
        max: 5000,
        synonyms: ['testo', 'anamnesi', 'descrizione', 'contenuto'],
      },
      {
        key: 'parente',
        label: 'Parente',
        kind: 'choice',
        choices: RELATIVES.map((r) => ({ key: r.key, label: r.label })),
        synonyms: ['parente', 'familiare', 'grado'],
      },
      {
        key: 'codice',
        label: 'Codice ICD-9-CM della patologia',
        kind: 'code',
        synonyms: ['codice', 'icd', 'icd9'],
      },
      {
        key: 'etaEsordio',
        label: 'Età all’esordio',
        kind: 'integer',
        synonyms: ['etaesordio', 'eta'],
      },
      // I numeri della storia ostetrica (D310), solo per «Gravidanze»: uno per codice (D322).
      ...PREGNANCY_COUNTS.map((c): ImportField => ({
        key: pregnancyCountField(c.code),
        label: `Storia ostetrica: ${c.label}`,
        kind: 'integer',
        synonyms: [`numero${normalizeHeaderName(c.label)}`, normalizeHeaderName(c.label)],
        hint: 'Solo per la sezione «Gravidanze»: un numero intero da 0 a 99.',
      })),
      ...entryCommon,
      sourceId,
    ],
  },
  {
    key: 'stili_di_vita',
    label: 'Stili di vita e fattori di rischio',
    menu: 'Storia clinica › Stili di vita',
    order: 9,
    mainField: 'fattore',
    naturalKey: ['data', 'fattore', 'valore'],
    notes: 'Il Profilo sanitario riconosce fumo, alcol e attività fisica.',
    fields: [
      patientKey,
      entryDate,
      {
        key: 'fattore',
        label: 'Fattore',
        kind: 'text',
        required: true,
        max: 100,
        synonyms: ['fattore', 'fattorerischio', 'stiledivita', 'abitudine'],
      },
      {
        key: 'valore',
        label: 'Valore',
        kind: 'text',
        required: true,
        max: 300,
        synonyms: ['valore', 'descrizione', 'quantita'],
      },
      ...entryCommon,
      sourceId,
    ],
  },
  {
    key: 'esame_obiettivo',
    label: 'Esame obiettivo e valutazioni',
    menu: 'Storia clinica › Esame obiettivo',
    order: 10,
    mainField: 'testo',
    naturalKey: ['data', 'testo'],
    notes: 'Una scheda di valutazione entra come testo, con il nome della scala e il punteggio.',
    fields: [
      patientKey,
      entryDate,
      {
        key: 'testo',
        label: 'Testo',
        kind: 'text',
        required: true,
        max: 5000,
        synonyms: ['testo', 'esameobiettivo', 'eo', 'descrizione'],
      },
      {
        key: 'scala',
        label: 'Scala o scheda',
        kind: 'text',
        max: 100,
        synonyms: ['scala', 'scheda'],
      },
      {
        key: 'punteggio',
        label: 'Punteggio',
        kind: 'text',
        max: 50,
        synonyms: ['punteggio', 'score'],
      },
      ...entryCommon,
      sourceId,
    ],
  },
  {
    key: 'capacita_motoria',
    label: 'Capacità motoria',
    menu: 'Storia clinica › Capacità motoria',
    order: 11,
    mainField: 'capacita',
    naturalKey: ['data', 'capacita'],
    notes: 'Valori del dizionario ufficiale del Profilo sanitario.',
    fields: [
      patientKey,
      entryDate,
      {
        key: 'capacita',
        label: 'Capacità motoria',
        kind: 'choice',
        required: true,
        choices: MOTOR_CAPACITIES.map((m) => ({ key: m.key, label: m.label })),
        synonyms: ['capacita', 'capacitamotoria', 'autonomia', 'deambulazione'],
      },
      ...entryCommon,
      sourceId,
    ],
  },
  {
    key: 'parametri',
    label: 'Parametri e misure',
    menu: 'Cartella › Parametri',
    order: 12,
    mainField: 'parametro',
    naturalKey: ['data', 'parametro', 'valore'],
    notes:
      'Due modi: una colonna «parametro» e una «valore», con l’unità se il file la dà, oppure una colonna per ogni parametro (una voce per cella piena), nell’unità principale. Le unità sono quelle della cartella; valgono i limiti dei parametri dello studio.',
    fields: [
      patientKey,
      entryDate,
      {
        key: 'parametro',
        label: 'Parametro (se in una colonna)',
        kind: 'choice',
        choices: MEASURES.map((m) => ({ key: m.key, label: `${m.label} (${m.unit})` })),
        synonyms: ['parametro', 'misura', 'tipoparametro'],
      },
      {
        key: 'valore',
        label: 'Valore (insieme a «Parametro»)',
        kind: 'number',
        synonyms: ['valore', 'risultato', 'value'],
      },
      {
        key: 'unita',
        label: 'Unità (insieme a «Parametro»; vuota: la principale)',
        kind: 'text',
        synonyms: ['unita', 'unitadimisura', 'um', 'unit'],
      },
      ...MEASURES.map((m): ImportField => ({
        key: `valore_${m.key}`,
        label: `${m.label} (${m.unit})`,
        kind: 'number',
        synonyms: [normalizeHeaderName(m.label), normalizeHeaderName(m.key)],
      })),
      ...entryCommon,
      sourceId,
    ],
  },
  {
    key: 'vaccinazioni',
    label: 'Vaccinazioni',
    menu: 'Storia clinica › Vaccinazioni',
    order: 13,
    mainField: 'vaccino',
    naturalKey: ['data', 'vaccino', 'lotto'],
    notes:
      'Data di somministrazione, vaccino, lotto e dose; per l’antinfluenzale stagione e categoria.',
    fields: [
      patientKey,
      { ...entryDate, label: 'Data di somministrazione' },
      {
        key: 'vaccino',
        label: 'Vaccino',
        kind: 'text',
        required: true,
        max: 200,
        synonyms: ['vaccino', 'vaccinazione', 'nomevaccino'],
      },
      { key: 'lotto', label: 'Lotto', kind: 'text', max: 50, synonyms: ['lotto', 'lot'] },
      {
        key: 'dose',
        label: 'Numero della dose',
        kind: 'integer',
        synonyms: ['dose', 'numerodose', 'ndose'],
      },
      {
        key: 'campagna',
        label: 'Campagna',
        kind: 'text',
        max: 100,
        synonyms: ['campagna', 'stagione'],
      },
      // Per l'elenco dei vaccinati contro l'influenza (D354): valori del catalogo, controllati.
      {
        key: 'stagione',
        label: 'Stagione antinfluenzale (es. 2026-2027)',
        kind: 'text',
        max: 9,
        synonyms: ['stagioneantinfluenzale', 'stagioneinfluenzale'],
      },
      {
        key: 'categoria',
        label: 'Categoria della vaccinazione antinfluenzale (codice del catalogo)',
        kind: 'text',
        max: 40,
        synonyms: ['categoriadirischio', 'categoriarischio', 'categoriaantinfluenzale'],
      },
      ...entryCommon,
      sourceId,
    ],
  },
  {
    key: 'esami_laboratorio',
    label: 'Esami di laboratorio',
    menu: 'Cartella › Esami',
    order: 14,
    mainField: 'analita',
    naturalKey: ['data', 'analita', 'valore'],
    notes: 'Un risultato per riga: analita, valore e unità come nel referto.',
    fields: [
      patientKey,
      { ...entryDate, label: 'Data del prelievo o del referto' },
      {
        key: 'analita',
        label: 'Analita',
        kind: 'text',
        required: true,
        max: 200,
        synonyms: ['analita', 'esame', 'parametro', 'test'],
      },
      {
        key: 'valore',
        label: 'Valore',
        kind: 'text',
        required: true,
        max: 50,
        synonyms: ['valore', 'risultato', 'esito'],
      },
      { key: 'unita', label: 'Unità di misura', kind: 'text', max: 30, synonyms: ['unita', 'um'] },
      {
        key: 'minimo',
        label: 'Limite inferiore di riferimento',
        kind: 'text',
        max: 20,
        synonyms: ['minimo', 'min', 'limiteinferiore'],
      },
      {
        key: 'massimo',
        label: 'Limite superiore di riferimento',
        kind: 'text',
        max: 20,
        synonyms: ['massimo', 'max', 'limitesuperiore'],
      },
      {
        key: 'riferimento',
        label: 'Valori di riferimento (testo)',
        kind: 'text',
        max: 200,
        synonyms: ['riferimento', 'valoririferimento', 'range'],
      },
      {
        key: 'codicePrestazione',
        label: 'Codice della prestazione',
        kind: 'code',
        synonyms: ['codiceprestazione', 'codicenomenclatore'],
      },
      // Il codice LOINC dell'esame (D310), anche dal Profilo in CDA2 (D322).
      {
        key: 'codiceLoinc',
        label: 'Codice LOINC dell’esame',
        kind: 'code',
        synonyms: ['loinc', 'codiceloinc'],
        hint: 'Facoltativo: si controlla sul dizionario LOINC del Ministero, come nel modulo.',
      },
      ...entryCommon,
      sourceId,
    ],
  },
  {
    key: 'terapie',
    label: 'Farmaci in terapia',
    menu: 'Farmaci › Terapie (in corso, concluse o sospese)',
    order: 15,
    mainField: 'farmaco',
    naturalKey: ['farmaco', 'aic', 'inizio'],
    notes:
      'La scheda della terapia con gli stessi controlli dell’inserimento a mano. Le terapie concluse entrano come concluse, con la data di fine.',
    fields: [
      patientKey,
      {
        key: 'farmaco',
        label: 'Farmaco (nome e confezione)',
        kind: 'text',
        required: true,
        max: 300,
        synonyms: ['farmaco', 'nomefarmaco', 'specialita', 'denominazione', 'drug'],
      },
      {
        key: 'aic',
        label: 'AIC (9 cifre)',
        kind: 'code',
        digits: 9,
        synonyms: ['aic', 'codiceaic', 'minsan'],
      },
      {
        key: 'principioAttivo',
        label: 'Principio attivo',
        kind: 'text',
        max: 300,
        synonyms: ['principioattivo', 'principio', 'molecola'],
      },
      { key: 'atc', label: 'ATC', kind: 'code', synonyms: ['atc', 'codiceatc'] },
      {
        key: 'tipo',
        label: 'Tipo di terapia',
        kind: 'choice',
        required: true,
        choices: [
          { key: 'cronica', label: 'Cronica' },
          { key: 'al_bisogno', label: 'Al bisogno' },
          { key: 'ciclo', label: 'Ciclo con data di fine' },
        ],
        synonyms: ['tipo', 'tipoterapia', 'cronica'],
      },
      {
        key: 'inizio',
        label: 'Inizio',
        kind: 'date',
        required: true,
        synonyms: ['inizio', 'datainizio', 'dal'],
      },
      { key: 'fine', label: 'Fine', kind: 'date', synonyms: ['fine', 'datafine', 'al'] },
      {
        key: 'stato',
        label: 'Stato',
        kind: 'choice',
        choices: [
          { key: 'in_corso', label: 'In corso' },
          { key: 'conclusa', label: 'Conclusa' },
          { key: 'sospesa', label: 'Sospesa' },
        ],
        synonyms: ['stato', 'statoterapia'],
        hint: 'Se vuoto, la terapia è in corso.',
      },
      {
        key: 'motivoSospensione',
        label: 'Motivo della sospensione',
        kind: 'text',
        max: 500,
        synonyms: ['motivosospensione', 'motivo'],
      },
      { key: 'dose', label: 'Dose', kind: 'text', max: 50, synonyms: ['dose', 'dosaggio'] },
      {
        key: 'unitaDose',
        label: 'Unità della dose',
        kind: 'text',
        max: 50,
        synonyms: ['unitadose', 'unita'],
      },
      {
        key: 'frequenza',
        label: 'Frequenza',
        kind: 'text',
        max: 100,
        synonyms: ['frequenza', 'posologia', 'pos'],
      },
      {
        key: 'momento',
        label: 'Momento della giornata',
        kind: 'text',
        max: 100,
        synonyms: ['momento', 'orario'],
      },
      { key: 'via', label: 'Via di somministrazione', kind: 'text', max: 100, synonyms: ['via'] },
      {
        key: 'unitaAlGiorno',
        label: 'Unità al giorno (per il contatore R11)',
        kind: 'number',
        synonyms: ['unitaalgiorno', 'unitagiorno'],
      },
      {
        key: 'confezioni',
        label: 'Confezioni per ricetta',
        kind: 'integer',
        required: true,
        synonyms: ['confezioni', 'pezzi', 'quantita', 'nconfezioni'],
        hint: 'Da 1 a 99. Se il file non lo dice, indica un valore uguale per tutte le righe.',
      },
      {
        key: 'esenzioneAbituale',
        label: 'Esenzione abituale',
        kind: 'code',
        synonyms: ['esenzione', 'esenzioneabituale'],
      },
      { key: 'notaAifa', label: 'Nota AIFA', kind: 'code', synonyms: ['notaaifa', 'nota'] },
      {
        key: 'istruzioni',
        label: 'Istruzioni per il paziente',
        kind: 'text',
        max: 1000,
        synonyms: ['istruzioni', 'indicazioni'],
      },
      yesNo('riservata', 'Riservata (visibile solo al medico)', ['riservata', 'riservato']),
      yesNo('importante', 'Importante', ['importante']),
      yesNo('nonSostituibile', 'Non sostituibile', ['nonsostituibile']),
      {
        key: 'motivoNonSostituibile',
        label: 'Motivo della non sostituibilità (R13)',
        kind: 'text',
        max: 500,
        synonyms: ['motivononsostituibile'],
      },
      {
        key: 'codiceMotivazioneNonSostituibile',
        label: 'Codice della motivazione di non sostituibilità, da 1 a 4 (R13)',
        kind: 'code',
        synonyms: ['codicemotivazione', 'codmotivazione', 'codicemotivazionenonsostituibile'],
      },
      sourceId,
    ],
  },
  {
    key: 'piani_terapeutici',
    label: 'Piani terapeutici',
    menu: 'Terapia del paziente · Piani terapeutici',
    order: 15.5,
    mainField: 'farmaco',
    naturalKey: ['farmaco', 'rilasciatoIl'],
    notes:
      'Il piano del farmaco con le date di rilascio e di scadenza, come la scheda del piano. L’AIC, se c’è, lega il piano alla confezione; il principio attivo si può prendere dal testo fra parentesi.',
    fields: [
      patientKey,
      {
        key: 'farmaco',
        label: 'Farmaco',
        kind: 'text',
        required: true,
        max: 300,
        synonyms: ['farmaco', 'nomefarmaco', 'specialita', 'denominazione'],
      },
      {
        key: 'aic',
        label: 'Codice AIC',
        kind: 'code',
        digits: 9,
        synonyms: ['aic', 'codiceaic', 'minsan'],
      },
      {
        key: 'principioAttivo',
        label: 'Principio attivo',
        kind: 'text',
        max: 300,
        synonyms: ['principioattivo', 'principio', 'molecola'],
      },
      {
        key: 'rilasciatoIl',
        label: 'Rilasciato il',
        kind: 'date',
        required: true,
        synonyms: ['rilasciatoil', 'rilascio', 'datarilascio', 'validodal', 'validadal', 'dal'],
      },
      {
        key: 'scadeIl',
        label: 'Scade il',
        kind: 'date',
        required: true,
        synonyms: ['scadeil', 'scadenza', 'datascadenza', 'finoal', 'validoal', 'validaal', 'al'],
      },
      {
        key: 'centro',
        label: 'Centro che l’ha rilasciato',
        kind: 'text',
        max: 200,
        synonyms: ['centro', 'centroprescrittore', 'struttura'],
      },
      {
        key: 'specialista',
        label: 'Specialista',
        kind: 'text',
        max: 200,
        synonyms: ['specialista', 'medicospecialista'],
      },
      {
        key: 'confezioniAutorizzate',
        label: 'Confezioni autorizzate',
        kind: 'integer',
        synonyms: ['confezioniautorizzate', 'confezioni'],
      },
      {
        key: 'posologia',
        label: 'Posologia del piano',
        kind: 'text',
        max: 500,
        synonyms: ['posologia', 'pos', 'dosaggio'],
      },
      yesNo('cartaceo', 'Piano su carta', ['cartaceo', 'sucarta', 'carta']),
      yesNo('riservato', 'Riservato (visibile solo al medico)', ['riservato', 'riservata']),
      { key: 'note', label: 'Note', kind: 'text', max: 1000, synonyms: ['note', 'annotazioni'] },
      sourceId,
    ],
  },
  {
    key: 'ricette_passate',
    label: 'Farmaci e prestazioni prescritti con altri programmi',
    menu: 'Farmaci prescritti · Visite ed esami prescritti (storico, sola lettura)',
    order: 16,
    mainField: 'data',
    sheetNames: ['ricette', 'prescrizioni'],
    naturalKey: [
      'data',
      'tipo',
      'aic',
      'farmaco',
      'codicePrestazione',
      'descrizionePrestazione',
      'nre',
    ],
    notes:
      'Ricette fatte con un altro programma: si vedono nello storico, non si firmano, non si inviano e non si annullano verso il servizio della regione.',
    fields: [
      patientKey,
      {
        key: 'data',
        label: 'Data della ricetta',
        kind: 'date',
        required: true,
        synonyms: [
          'data',
          'dataricetta',
          'dataprescrizione',
          'del',
          'ultprescr',
          'ultimaprescrizione',
        ],
      },
      {
        key: 'tipo',
        label: 'Farmaco o prestazione',
        kind: 'choice',
        required: true,
        choices: [
          { key: 'farmaco', label: 'Farmaco' },
          { key: 'prestazione', label: 'Prestazione (visita o esame)' },
        ],
        synonyms: ['tipo', 'tiporicetta', 'tipoprescrizione'],
      },
      {
        key: 'farmaco',
        label: 'Farmaco',
        kind: 'text',
        max: 300,
        synonyms: ['farmaco', 'nomefarmaco', 'specialita', 'denominazione'],
      },
      {
        key: 'aic',
        label: 'AIC (9 cifre)',
        kind: 'code',
        digits: 9,
        synonyms: ['aic', 'codiceaic'],
      },
      {
        key: 'principioAttivo',
        label: 'Principio attivo',
        kind: 'text',
        max: 300,
        synonyms: ['principioattivo', 'principio'],
      },
      { key: 'atc', label: 'ATC', kind: 'code', synonyms: ['atc'] },
      {
        key: 'quantita',
        label: 'Quantità (confezioni)',
        kind: 'integer',
        synonyms: ['quantita', 'confezioni', 'pezzi', 'qta'],
      },
      {
        key: 'posologia',
        label: 'Posologia',
        kind: 'text',
        max: 500,
        synonyms: ['posologia', 'dosaggio', 'pos'],
      },
      {
        key: 'codicePrestazione',
        label: 'Codice della prestazione',
        kind: 'code',
        synonyms: ['codiceprestazione', 'codice', 'codicenomenclatore'],
      },
      {
        key: 'descrizionePrestazione',
        label: 'Descrizione della prestazione',
        kind: 'text',
        max: 300,
        synonyms: ['prestazione', 'descrizioneprestazione', 'esame', 'visita'],
      },
      { key: 'nre', label: 'NRE', kind: 'code', synonyms: ['nre', 'numeroricetta'] },
      {
        key: 'prescrittore',
        label: 'Medico prescrittore',
        kind: 'text',
        max: 200,
        synonyms: ['prescrittore', 'medico', 'medicoprescrittore'],
      },
      { key: 'note', label: 'Note', kind: 'text', max: 2000, synonyms: ['note'] },
      sourceId,
    ],
  },
  // Le voci delle sezioni del Profilo che mancavano al caso 476 (D309), che arrivano anche dal
  // Profilo di un altro medico in CDA2 (D322): con gli stessi controlli del modulo.
  {
    key: 'protesi',
    label: 'Protesi, impianti e ausili',
    menu: 'Voci cliniche › Protesi e impianti',
    order: 17,
    naturalKey: ['data', 'codiceCnd'],
    notes:
      'Il codice della Classificazione Nazionale dei Dispositivi medici (CND) si controlla sul dizionario del Ministero, come nel modulo.',
    fields: [
      patientKey,
      entryDate,
      {
        key: 'codiceCnd',
        label: 'Codice CND del dispositivo',
        kind: 'code',
        required: true,
        synonyms: ['cnd', 'codicecnd', 'codicedispositivo'],
      },
      {
        key: 'descrizione',
        label: 'Descrizione',
        kind: 'text',
        max: 500,
        synonyms: ['descrizione', 'dispositivo', 'protesi', 'impianto', 'ausilio'],
      },
      {
        key: 'dal',
        label: 'Impiantato o fornito il',
        kind: 'date',
        synonyms: ['dal', 'dataimpianto', 'datafornitura'],
      },
      ...entryCommon,
      sourceId,
    ],
  },
  {
    key: 'interventi',
    label: 'Interventi e procedure',
    menu: 'Voci cliniche › Interventi e procedure',
    order: 18,
    mainField: 'descrizione',
    naturalKey: ['data', 'descrizione', 'codice'],
    notes:
      'Il codice della procedura si controlla fra le procedure ICD-9-CM, come nel modulo. Un intervento in corso non ha la data di fine.',
    fields: [
      patientKey,
      { ...entryDate, label: 'Inizio dell’intervento o della procedura' },
      {
        key: 'descrizione',
        label: 'Descrizione',
        kind: 'text',
        required: true,
        max: 300,
        synonyms: ['descrizione', 'intervento', 'procedura'],
      },
      {
        key: 'codice',
        label: 'Codice della procedura (ICD-9-CM)',
        kind: 'code',
        synonyms: ['codice', 'codiceprocedura', 'codiceintervento'],
      },
      {
        key: 'stato',
        label: 'Stato',
        kind: 'choice',
        choices: PROCEDURE_STATES.map((key) => ({ key, label: ACT_STATE_LABELS[key] })),
        synonyms: ['stato', 'statointervento'],
        hint: 'Se vuoto, l’intervento è concluso.',
      },
      {
        key: 'al',
        label: 'Fine',
        kind: 'date',
        synonyms: ['al', 'datafine', 'fine'],
      },
      {
        key: 'codiceDiagnosi',
        label: 'Codice ICD-9-CM della diagnosi',
        kind: 'code',
        synonyms: ['codicediagnosi'],
      },
      {
        key: 'diagnosi',
        label: 'Diagnosi',
        kind: 'text',
        max: 300,
        synonyms: ['diagnosi', 'motivo'],
      },
      {
        key: 'struttura',
        label: 'Struttura',
        kind: 'text',
        max: 200,
        synonyms: ['struttura', 'ospedale', 'presidio'],
      },
      ...entryCommon,
      sourceId,
    ],
  },
  {
    key: 'visite_ricoveri',
    label: 'Visite e ricoveri',
    menu: 'Voci cliniche › Visite e ricoveri',
    order: 19,
    naturalKey: ['data', 'tipoIncontro'],
    notes:
      'Visite e ricoveri già avvenuti. Il tipo si controlla sull’elenco ufficiale del Profilo, come nel modulo.',
    fields: [
      patientKey,
      { ...entryDate, label: 'Inizio della visita o del ricovero' },
      {
        key: 'tipoIncontro',
        label: 'Tipo di visita o di ricovero (codice dell’elenco ufficiale)',
        kind: 'code',
        required: true,
        synonyms: ['tipoincontro', 'tipovisita', 'tiporicovero', 'codicetipo'],
      },
      {
        key: 'struttura',
        label: 'Struttura',
        kind: 'text',
        max: 200,
        synonyms: ['struttura', 'ospedale', 'reparto'],
      },
      {
        key: 'al',
        label: 'Fine',
        kind: 'date',
        synonyms: ['al', 'datafine', 'fine', 'dimissione', 'datadimissione'],
      },
      {
        key: 'motivo',
        label: 'Motivo',
        kind: 'text',
        max: 500,
        synonyms: ['motivo', 'motivoricovero', 'diagnosi'],
      },
      ...entryCommon,
      sourceId,
    ],
  },
  // Dati nuovi fuori dal dispositivo medico (D385, D420), con gli stessi controlli del modulo.
  {
    key: 'screening',
    label: 'Screening oncologici',
    menu: 'Voci cliniche › Screening oncologici',
    order: 19.5,
    mainField: 'test',
    naturalKey: ['data', 'programma', 'test'],
    notes:
      'Screening fatti: programma e test dagli atti citati dai LEA; l’approfondimento con il nome dell’esame. L’esito è quello del referto.',
    fields: [
      patientKey,
      { ...entryDate, label: 'Data del test' },
      {
        key: 'programma',
        label: 'Programma',
        kind: 'choice',
        required: true,
        choices: SCREENING_PROGRAMS.map((key) => ({ key, label: SCREENING_PROGRAM_LABELS[key] })),
        synonyms: ['programma', 'screening', 'tiposcreening'],
      },
      {
        key: 'test',
        label: 'Test',
        kind: 'choice',
        required: true,
        choices: SCREENING_TESTS.map((key) => ({ key, label: SCREENING_TEST_LABELS[key] })),
        synonyms: ['test', 'esame', 'testdiscreening'],
      },
      {
        key: 'nomeTest',
        label: 'Esame di approfondimento',
        kind: 'text',
        max: 200,
        synonyms: [
          'nometest',
          'esamediapprofondimento',
          'esamedellapprofondimento',
          'approfondimento',
        ],
      },
      {
        key: 'esito',
        label: 'Esito',
        kind: 'choice',
        choices: SCREENING_RESULTS.map((key) => ({ key, label: SCREENING_RESULT_LABELS[key] })),
        synonyms: ['esito', 'risultato'],
      },
      ...entryCommon,
      sourceId,
    ],
  },
  {
    key: 'lavoro',
    label: 'Lavoro ed esposizioni',
    menu: 'Voci cliniche › Lavoro ed esposizioni',
    order: 19.6,
    mainField: 'datore',
    naturalKey: ['datore', 'dal'],
    notes:
      'Le attività lavorative del paziente, con i campi dei certificati dell’INAIL: le bozze dei certificati le propongono dalla cartella.',
    fields: [
      patientKey,
      { ...entryDate, label: 'Registrato il' },
      {
        key: 'datore',
        label: 'Datore di lavoro',
        kind: 'text',
        required: true,
        max: WORK_INJURY_LIMITS.employer,
        synonyms: ['datore', 'datoredilavoro', 'azienda', 'ragionesociale', 'ditta'],
      },
      { key: 'dal', label: 'Dal', kind: 'date', synonyms: ['dal', 'inizio', 'datainizio'] },
      { key: 'al', label: 'Al', kind: 'date', synonyms: ['al', 'fine', 'datafine'] },
      {
        key: 'assicurato',
        label: 'Assicurato',
        kind: 'choice',
        required: true,
        choices: INSURED_KINDS.map((key) => ({ key, label: INSURED_KIND_LABELS[key] })),
        synonyms: ['assicurato', 'tipoassicurato', 'rapporto'],
      },
      {
        key: 'assicuratoAltro',
        label: 'Altro tipo di assicurato',
        kind: 'text',
        max: 100,
        synonyms: ['assicuratoaltro', 'altrotipodiassicurato'],
      },
      {
        key: 'via',
        label: 'Indirizzo della sede',
        kind: 'text',
        max: WORK_INJURY_LIMITS.street,
        synonyms: ['via', 'indirizzo', 'indirizzodellasede'],
      },
      { key: 'civico', label: 'Numero civico', kind: 'code', synonyms: ['civico', 'numerocivico'] },
      { key: 'cap', label: 'CAP', kind: 'code', synonyms: ['cap'] },
      {
        key: 'comune',
        label: 'Comune della sede (codice ISTAT)',
        kind: 'code',
        synonyms: ['comune', 'istat', 'codiceistat', 'codiceistatdelcomune', 'comunedellasede'],
      },
      {
        key: 'settore',
        label: 'Settore',
        kind: 'choice',
        choices: WORK_SECTORS.map((key) => ({ key, label: WORK_SECTOR_LABELS[key] })),
        synonyms: ['settore', 'settorelavorativo'],
      },
      {
        key: 'sottosettore',
        label: 'Sottosettore',
        kind: 'text',
        max: 200,
        synonyms: ['sottosettore'],
      },
      {
        key: 'mansione',
        label: 'Mansione',
        kind: 'text',
        max: WORK_INJURY_LIMITS.task,
        synonyms: ['mansione', 'attivitalavorativa', 'qualifica'],
      },
      {
        key: 'esposizioni',
        label: 'Esposizioni',
        kind: 'text',
        max: 1000,
        synonyms: ['esposizioni', 'rischio', 'agenti', 'esposizione'],
      },
      ...entryCommon,
      sourceId,
    ],
  },
  // Volontà del paziente e consenso informato (D385, D421): legge 219/2017.
  {
    key: 'dat',
    label: 'Disposizioni anticipate di trattamento (DAT)',
    menu: 'Voci cliniche › Disposizioni anticipate di trattamento (DAT)',
    order: 19.7,
    mainField: 'atto',
    naturalKey: ['data', 'atto'],
    notes:
      'Le DAT del paziente (legge 219/2017, art. 4): l’atto, la forma, dove si trovano e il fiduciario. Vale l’ultima dichiarazione non annullata. La copia si allega alla voce; dalla nostra esportazione rientra con la voce.',
    fields: [
      patientKey,
      {
        ...entryDate,
        label: 'Data delle DAT o della revoca',
        synonyms: [...entryDate.synonyms, 'datadat', 'datadelledat', 'datarevoca'],
      },
      {
        key: 'atto',
        label: 'Atto',
        kind: 'choice',
        required: true,
        choices: ADVANCE_DIRECTIVE_ACTS.map((key) => ({
          key,
          label: ADVANCE_DIRECTIVE_ACT_LABELS[key],
          ...(key === 'espresse'
            ? { aliases: ['espresse', 'rinnovate', 'modificate', 'redatte', 'depositate'] }
            : { aliases: ['revoca', 'revocate'] }),
        })),
        synonyms: ['atto', 'dat', 'dichiarazione'],
      },
      {
        key: 'forma',
        label: 'Forma',
        kind: 'choice',
        required: true,
        choices: ADVANCE_DIRECTIVE_FORMS.map((key) => ({
          key,
          label: ADVANCE_DIRECTIVE_FORM_LABELS[key],
        })),
        synonyms: ['forma', 'formadelledat', 'modalita'],
      },
      {
        key: 'reperibili',
        label: 'Dove si trovano',
        kind: 'text',
        max: 300,
        synonyms: ['dovesitrovano', 'reperibili', 'reperibilita', 'depositatepresso', 'deposito'],
      },
      {
        key: 'fiduciarioCognome',
        label: 'Cognome del fiduciario',
        kind: 'text',
        max: 100,
        synonyms: ['cognomedelfiduciario', 'fiduciariocognome', 'cognomefiduciario'],
      },
      {
        key: 'fiduciarioNome',
        label: 'Nome del fiduciario',
        kind: 'text',
        max: 100,
        synonyms: ['nomedelfiduciario', 'fiduciarionome', 'nomefiduciario'],
      },
      {
        key: 'fiduciarioTelefono',
        label: 'Telefono del fiduciario',
        kind: 'text',
        max: 40,
        synonyms: ['telefonodelfiduciario', 'fiduciariotelefono', 'telefonofiduciario'],
      },
      {
        key: 'fiduciarioEmail',
        label: 'Email del fiduciario',
        kind: 'text',
        max: 200,
        synonyms: ['emaildelfiduciario', 'fiduciarioemail', 'emailfiduciario', 'mailfiduciario'],
      },
      yesNo(
        'fiduciarioAccetta',
        'Il fiduciario ha accettato la nomina',
        ['fiduciarioaccetta', 'accettazione', 'accettazionedelfiduciario', 'nominaaccettata'],
        'L’accettazione si fa con la firma delle DAT o con un atto successivo (art. 4, c. 2).',
      ),
      ...entryCommon,
      sourceId,
    ],
  },
  {
    key: 'consenso_informato',
    label: 'Consenso informato',
    menu: 'Voci cliniche › Consenso informato',
    order: 19.8,
    mainField: 'trattamento',
    naturalKey: ['data', 'trattamento', 'esito'],
    notes:
      'Consenso a un accertamento o a un trattamento (legge 219/2017, art. 1): accettazione, rifiuto o revoca, e come è documentato. Il documento firmato si allega alla voce; dalla nostra esportazione rientra con la voce. Il collegamento a una procedura si fa dalla cartella.',
    fields: [
      patientKey,
      {
        ...entryDate,
        label: 'Data del consenso',
        synonyms: [...entryDate.synonyms, 'dataconsenso', 'datadelconsenso'],
      },
      {
        key: 'trattamento',
        label: 'Accertamento o trattamento',
        kind: 'text',
        required: true,
        max: 300,
        synonyms: ['trattamento', 'accertamento', 'accertamentootrattamento', 'prestazione'],
      },
      {
        key: 'esito',
        label: 'Esito',
        kind: 'choice',
        required: true,
        choices: INFORMED_CONSENT_OUTCOMES.map((key) => ({
          key,
          label: INFORMED_CONSENT_OUTCOME_LABELS[key],
          ...(key === 'accettato'
            ? { aliases: ['accetta', 'si', 'consenso', 'favorevole'] }
            : key === 'rifiutato'
              ? { aliases: ['rifiuta', 'no', 'rifiuto', 'dissenso'] }
              : { aliases: ['revoca'] }),
        })),
        synonyms: ['esito', 'decisione', 'consenso'],
      },
      {
        key: 'modo',
        label: 'Come è documentato',
        kind: 'choice',
        required: true,
        choices: INFORMED_CONSENT_MODES.map((key) => ({
          key,
          label: INFORMED_CONSENT_MODE_LABELS[key],
          ...(key === 'scritto' ? { aliases: ['scritto', 'firmato', 'cartaceo'] } : {}),
        })),
        synonyms: ['comeedocumentato', 'modo', 'documentazione', 'forma', 'modalita'],
      },
      {
        key: 'espressoDa',
        label: 'Espresso da',
        kind: 'text',
        max: 200,
        synonyms: ['espressoda', 'firmatoda', 'rappresentante', 'firmatario'],
        hint: 'Se non è il paziente: il genitore, il tutore, l’amministratore di sostegno, l’incaricato.',
      },
      yesNo(
        'rinunciaInformazioni',
        'Il paziente ha rinunciato alle informazioni',
        ['rinunciaalleinformazioni', 'rinunciainformazioni', 'rinuncia'],
        'Art. 1, c. 3: il paziente può rifiutare in tutto o in parte le informazioni.',
      ),
      ...entryCommon,
      sourceId,
    ],
  },
  {
    key: 'tao',
    label: 'Terapia anticoagulante orale (TAO)',
    menu: 'Terapia anticoagulante (TAO)',
    order: 19.9,
    mainField: 'farmaco',
    sheetNames: ['diariodellatao', 'diariotao', 'tao', 'terapiaanticoagulante'],
    naturalKey: ['data', 'farmaco'],
    notes:
      'I controlli della terapia anticoagulante orale: il farmaco, l’INR e da dove viene, l’intervallo scritto dal medico, le dosi di ogni giorno fino al prossimo controllo e il prossimo controllo. Le dosi stanno in una cella, separate da «;», dal giorno del controllo al giorno prima del prossimo. Il legame con la terapia e con il referto si fa dalla cartella.',
    fields: [
      patientKey,
      {
        ...entryDate,
        label: 'Data del controllo',
        synonyms: [...entryDate.synonyms, 'datacontrollo', 'datadelcontrollo'],
      },
      {
        key: 'farmaco',
        label: 'Farmaco',
        kind: 'text',
        required: true,
        max: 200,
        synonyms: ['farmaco', 'anticoagulante', 'medicinale', 'farmacoanticoagulante'],
      },
      {
        key: 'inr',
        label: 'INR',
        kind: 'number',
        required: true,
        synonyms: ['inr', 'valoreinr', 'ptinr'],
      },
      {
        key: 'fonteInr',
        label: 'Da dove viene l’INR',
        kind: 'choice',
        required: true,
        choices: INR_SOURCES.map((key) => ({
          key,
          label: INR_SOURCE_LABELS[key],
          aliases:
            key === 'referto'
              ? ['laboratorio', 'lab', 'referto']
              : key === 'studio'
                ? ['studio', 'ambulatorio', 'coagulometro']
                : ['autocontrollo', 'paziente', 'domicilio'],
        })),
        synonyms: ['dadovevienelinr', 'fonteinr', 'provenienzainr', 'origineinr'],
      },
      {
        key: 'intervalloDa',
        label: 'Intervallo terapeutico, da',
        kind: 'number',
        synonyms: ['intervalloterapeuticoda', 'intervalloda', 'inrminimo', 'rangeda'],
      },
      {
        key: 'intervalloA',
        label: 'Intervallo terapeutico, a',
        kind: 'number',
        synonyms: ['intervalloterapeuticoa', 'intervalloa', 'inrmassimo', 'rangea'],
      },
      {
        key: 'unitaDose',
        label: 'Dosi in',
        kind: 'choice',
        required: true,
        choices: ANTICOAGULANT_DOSE_UNITS.map((key) => ({
          key,
          label: ANTICOAGULANT_DOSE_UNIT_LABELS[key],
          aliases: key === 'compresse' ? ['cp', 'compressa', 'cpr'] : ['milligrammi'],
        })),
        synonyms: ['dosiin', 'unitadose', 'unitadelledosi'],
      },
      {
        key: 'dosi',
        label: 'Dosi, dal giorno del controllo',
        kind: 'text',
        required: true,
        max: 4000,
        synonyms: [
          'dosidalgiornodelcontrollo',
          // L'etichetta della cartella stampata (D424).
          'dosidalcontrollo',
          'dosi',
          'schemadosi',
          'dosaggi',
        ],
        hint: 'Una dose per giorno, separate da «;», dal giorno del controllo al giorno prima del prossimo.',
      },
      {
        key: 'prossimoControllo',
        label: 'Prossimo controllo',
        kind: 'date',
        required: true,
        synonyms: ['prossimocontrollo', 'dataprossimocontrollo', 'prossimoinr'],
      },
      ...entryCommon,
      sourceId,
    ],
  },
  {
    key: 'glicemie',
    label: 'Glicemie del paziente',
    menu: 'Glicemie del paziente',
    order: 19.95,
    mainField: 'fonte',
    sheetNames: [
      'glicemie',
      'glicemiedelpaziente',
      'diarioglicemico',
      'diariodelleglicemie',
      'autocontrolloglicemico',
    ],
    naturalKey: ['data', 'fonte', 'valori'],
    notes:
      'Le glicemie che il paziente porta: da dove vengono (il suo diario, il glucometro o il file del glucometro), il glucometro e i valori. I valori stanno in una cella, separati da «;», ognuno con il giorno, l’ora se c’è, il momento della giornata, il valore e l’unità: «01/12/2026 07:30 prima di colazione 112 mg/dL». Il file che esporta il glucometro si legge dalla pagina «Glicemie del paziente» della cartella.',
    fields: [
      patientKey,
      {
        ...entryDate,
        hint: 'Il giorno in cui il medico ha registrato le glicemie; ogni valore ha il suo giorno.',
      },
      {
        key: 'fonte',
        label: 'Da dove vengono',
        kind: 'choice',
        required: true,
        choices: GLUCOSE_SOURCES.map((key) => ({
          key,
          label: GLUCOSE_SOURCE_LABELS[key],
          aliases:
            key === 'diario'
              ? ['diario', 'diariocartaceo', 'quaderno']
              : key === 'glucometro'
                ? ['glucometro', 'memoriadelglucometro', 'lettisulglucometro']
                : ['file', 'filedelglucometro', 'esportazione'],
        })),
        synonyms: ['dadovevengono', 'fonte', 'provenienza', 'origine'],
      },
      {
        key: 'glucometro',
        label: 'Glucometro',
        kind: 'text',
        max: GLUCOSE_DEVICE_MAX,
        synonyms: ['glucometro', 'strumento', 'apparecchio', 'modelloglucometro'],
      },
      {
        key: 'valori',
        label: 'Valori',
        kind: 'text',
        required: true,
        max: 60000,
        synonyms: ['valori', 'glicemie', 'misurazioni', 'letture'],
        hint: 'Un valore per pezzo, separati da «;»: «gg/mm/aaaa hh:mm momento valore unità», con l’ora facoltativa.',
      },
      ...entryCommon,
      sourceId,
    ],
  },
  {
    key: 'prestazioni_aggiuntive',
    label: 'Prestazioni aggiuntive (PPIP)',
    menu: 'Prestazioni aggiuntive · Distinta del mese',
    order: 20,
    naturalKey: ['data', 'codice', 'quantita'],
    notes:
      'Prestazioni fatte con un altro programma, con gli stessi controlli della registrazione a mano: catalogo in vigore il giorno, autorizzazione dove serve. Entrano nella distinta solo i mesi non ancora inviati; le altre restano nella storia della cartella.',
    fields: [
      patientKey,
      {
        key: 'data',
        label: 'Data dell’esecuzione',
        kind: 'date',
        required: true,
        synonyms: ['data', 'dataesecuzione', 'dataprestazione', 'eseguitail', 'del'],
      },
      {
        key: 'codice',
        label: 'Codice della prestazione (catalogo delle prestazioni aggiuntive)',
        kind: 'code',
        required: true,
        synonyms: ['codice', 'codiceprestazione', 'codiceppip'],
        hint: 'Il codice del catalogo in vigore il giorno dell’esecuzione. Se l’altro programma usa codici suoi, scrivi la corrispondenza.',
      },
      {
        key: 'quantita',
        label: 'Quantità',
        kind: 'integer',
        synonyms: ['quantita', 'qta', 'numeroprestazioni'],
        hint: 'Se manca, 1.',
      },
      {
        key: 'luogo',
        label: 'Luogo',
        kind: 'choice',
        required: true,
        choices: [
          { key: 'studio', label: 'In studio', aliases: ['ambulatorio', 's'] },
          { key: 'domicilio', label: 'A domicilio', aliases: ['domiciliare', 'casa', 'd'] },
        ],
        synonyms: ['luogo', 'luogoesecuzione', 'sede', 'dove'],
        hint: 'Se il file non lo dice, scegli un valore fisso.',
      },
      {
        key: 'autorizzazione',
        label: 'Estremi dell’autorizzazione',
        kind: 'text',
        max: 200,
        synonyms: ['autorizzazione', 'estremiautorizzazione', 'numeroautorizzazione'],
        hint: 'Obbligatori per le prestazioni soggette ad autorizzazione, come nella registrazione a mano.',
      },
      {
        key: 'note',
        label: 'Note',
        kind: 'text',
        max: 500,
        synonyms: ['note', 'annotazioni'],
      },
      yesNo(
        'giaInviata',
        'Già inviata all’ASL',
        ['giainviata', 'inviata', 'rendicontata', 'giarendicontata', 'trasmessa'],
        'Sì: già nella distinta mandata con l’altro programma, resta nella storia della cartella. Se manca, si considerano inviati i mesi la cui distinta scadeva prima dell’importazione.',
      ),
      sourceId,
    ],
  },
];

/**
 * Le destinazioni con i campi del paziente senza codice fiscale (D379), subito dopo il codice
 * fiscale: nelle voci cognome e nome con la data di nascita; nei pazienti cognome e nome, con la
 * data di nascita del paziente, per completare quello già in archivio.
 */
export const IMPORT_DESTINATIONS: readonly ImportDestination[] = DESTINATIONS.map((d) => {
  const at = d.fields.findIndex((f) => f.key === 'codiceFiscale') + 1;
  const extra = d.key === 'pazienti' ? [patientName] : [patientName, patientBirth];
  return { ...d, fields: [...d.fields.slice(0, at), ...extra, ...d.fields.slice(at)] };
});

/**
 * Le parti di un testo che una colonna può dare a un campo (D379): da una voce di una cartella
 * stampata la data, il valore con l'intervallo e l'unità, il testo fra parentesi in fondo (il
 * principio attivo dopo il nome del farmaco). Un elenco chiuso, senza espressioni scritte da chi
 * importa.
 */
export const IMPORT_EXTRACTIONS = [
  { key: 'data', label: 'La data dentro il testo (la prima)' },
  { key: 'valore', label: 'Il valore di «valore (minimo-massimo) unità»' },
  { key: 'minimo', label: 'Il minimo di «(minimo-massimo)»' },
  { key: 'massimo', label: 'Il massimo di «(minimo-massimo)»' },
  { key: 'unita', label: 'L’unità di misura di «valore (minimo-massimo) unità»' },
  { key: 'parentesi', label: 'Il testo fra parentesi in fondo' },
  { key: 'senza_parentesi', label: 'Il testo senza le parentesi in fondo' },
] as const;
export type ImportExtraction = (typeof IMPORT_EXTRACTIONS)[number]['key'];

const NUMBER = String.raw`[-+]?\d+(?:[.,]\d+)?`;
const VALUE_HEAD = new RegExp(String.raw`^([<>≤≥=]?\s*${NUMBER})\s*(.*)$`);
const RANGE = new RegExp(String.raw`^\s*(${NUMBER})\s*[-–÷]\s*(${NUMBER})\s*$`);

/** La parte di un testo scelta nella mappatura; «» se il testo non ce l'ha. */
export function extractText(text: string, how: ImportExtraction): string {
  const t = text.trim();
  if (how === 'data')
    return (
      /\b\d{1,2}[/.-]\d{1,2}[/.-]\d{4}\b/.exec(t)?.[0] ?? /\b\d{4}-\d{2}-\d{2}\b/.exec(t)?.[0] ?? ''
    );
  const last = /\(([^()]*)\)\s*$/.exec(t);
  if (how === 'parentesi') return last ? last[1]!.trim() : '';
  if (how === 'senza_parentesi') return last ? t.slice(0, last.index).trim() : t;
  // «valore (minimo-massimo) unità», oppure «valore unità (minimo-massimo)», oppure il valore solo.
  const paren = /^(.*?)\s*\(([^()]*)\)\s*(.*)$/.exec(t);
  const head = paren ? paren[1]!.trim() : t;
  const inner = paren ? paren[2]! : '';
  const tail = paren ? paren[3]!.trim() : '';
  const v = VALUE_HEAD.exec(head);
  if (how === 'valore') return v ? v[1]!.replace(/\s+/g, '') : head;
  if (how === 'unita') return tail || (v ? v[2]!.trim() : '');
  const r = RANGE.exec(inner);
  if (!r) return '';
  return how === 'minimo' ? r[1]! : r[2]!;
}

/**
 * Il campo dell'importazione di un numero della storia ostetrica (D310, D322): «numero_» e il
 * codice LOINC con «_» al posto del trattino, come «numero_11996_6».
 */
export function pregnancyCountField(code: string): string {
  return `numero_${code.replace(/-/g, '_')}`;
}

export function importDestination(key: string): ImportDestination | undefined {
  return IMPORT_DESTINATIONS.find((d) => d.key === key);
}

/** Valori letti come «sì» e come «no» nei campi sì/no (oltre a una tabella di corrispondenza). */
export const YES_VALUES = ['sì', 'si', 's', 'vero', 'true', 'x', '1'] as const;
export const NO_VALUES = ['no', 'n', 'falso', 'false', '0'] as const;

/**
 * Come si leggono le date scritte come testo. Giorno, mese e anno (GG/MM/AAAA, anche con «-» o
 * «.») e AAAA-MM-GG non si confondono tra loro, quindi valgono insieme; il mese prima del giorno
 * non si legge. Le celle di data di un XLSX hanno già la data certa. Un anno a due cifre non si
 * legge: il secolo non si indovina.
 */
export const IMPORT_DATE_FORMATS = [
  { key: 'testo', label: 'GG/MM/AAAA o AAAA-MM-GG' },
  { key: 'seriale', label: 'Numero seriale (es. 45123)' },
] as const;
export type ImportDateFormat = (typeof IMPORT_DATE_FORMATS)[number]['key'];

/**
 * Numeri scritti come testo: la virgola o il punto separano i decimali (12,5 o 12.5). Il
 * separatore delle migliaia non si accetta: «1.234» sarebbe ambiguo.
 */
export const IMPORT_NUMBER_RULE =
  'Decimali con la virgola o con il punto (12,5 o 12.5), senza separatore delle migliaia.';

/** Le colonne che i sinonimi dei campi riconoscono: un nome uguale vale più di uno che lo contiene. */
/**
 * Le colonne del paziente che il lettore delle cartelle stampate mette in ogni foglio (D379), con il
 * nome normalizzato: valgono meno di una colonna con il nome del campo, perché quella è il dato
 * scritto nella cartella («Luogo di nascita: …»), questa ciò che il lettore ne ricava (D388).
 */
const DOCUMENT_IDENTITY_COLUMNS = new Set([
  'pazientenominativo',
  'pazientedatadinascita',
  'pazienteluogodinascita',
  'pazientecodicefiscale',
]);

function synonymColumns(
  destination: ImportDestination,
  headers: readonly string[],
): Record<string, number> {
  const normalized = headers.map(normalizeHeaderName);
  const scores: { field: string; column: number; score: number }[] = [];
  for (const f of destination.fields) {
    normalized.forEach((h, column) => {
      if (!h) return;
      let score = 0;
      for (const s of f.synonyms) {
        if (h === s) score = Math.max(score, DOCUMENT_IDENTITY_COLUMNS.has(s) ? 2 : 3);
        else if (s.length >= 4 && h.includes(s)) score = Math.max(score, 1);
      }
      if (score > 0) scores.push({ field: f.key, column, score });
    });
  }
  scores.sort((a, b) => b.score - a.score || a.column - b.column);
  const out: Record<string, number> = {};
  const used = new Set<number>();
  for (const s of scores) {
    if (s.field in out || used.has(s.column)) continue;
    out[s.field] = s.column;
    used.add(s.column);
  }
  return out;
}

/** La colonna che il lettore dei documenti dà al testo della voce (D379, D388). */
const DOCUMENT_TEXT_COLUMN = 'testo';

/**
 * Suggerimento di un campo per ogni colonna, dai nomi delle intestazioni: un nome uguale a un
 * sinonimo vale più di un nome che lo contiene. Ogni colonna va al più a un campo. La colonna
 * «Testo» di una cartella stampata, se nessun sinonimo l'ha presa, va al campo principale della
 * destinazione, se è ancora libero (D388).
 */
export function suggestColumns(
  destination: ImportDestination,
  headers: readonly string[],
): Record<string, number> {
  const out = synonymColumns(destination, headers);
  const main = destination.mainField;
  const text = headers.findIndex((h) => normalizeHeaderName(h) === DOCUMENT_TEXT_COLUMN);
  if (main && !(main in out) && text >= 0 && !Object.values(out).includes(text)) out[main] = text;
  return out;
}

/**
 * Le sezioni della cartella stampata dal programma (D388) che non hanno un menu in cui entrare: il
 * foglio si legge, ma non si propone nessuna destinazione. I titoli sono quelli dell'esportazione.
 */
export const PRINTED_SECTIONS_WITHOUT_DESTINATION = [
  'Piani di cura',
  'Donazione di organi',
  'Reti di patologia',
] as const;

/**
 * Destinazione più probabile per un foglio: quella con più campi obbligatori riconosciuti dai nomi
 * delle colonne, almeno due. Il nome del foglio, se è il nome di una destinazione o uno dei suoi
 * nomi di foglio, la sceglie, sempre con almeno due campi obbligatori riconosciuti; il titolo di
 * una sezione della cartella stampata che non ha una destinazione non ne propone nessuna (D388).
 */
export function suggestDestination(
  headers: readonly string[],
  sheetName?: string,
): { key: ImportDestinationKey; matched: number } | null {
  const name = sheetName ? normalizeHeaderName(sheetName) : '';
  if (name && PRINTED_SECTIONS_WITHOUT_DESTINATION.some((t) => normalizeHeaderName(t) === name))
    return null;
  let best: { key: ImportDestinationKey; matched: number; required: number } | null = null;
  for (const d of IMPORT_DESTINATIONS) {
    const found = synonymColumns(d, headers);
    const required = d.fields.filter((f) => f.required && f.key in found).length;
    const matched = Object.keys(found).length;
    if (required === 0) continue;
    const named =
      name !== '' && (normalizeHeaderName(d.label) === name || !!d.sheetNames?.includes(name));
    if (named && required >= 2) return { key: d.key, matched };
    if (!best || required > best.required || (required === best.required && matched > best.matched))
      best = { key: d.key, matched, required };
  }
  return best && best.required >= 2 ? { key: best.key, matched: best.matched } : null;
}
