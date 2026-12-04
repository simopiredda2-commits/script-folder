/**
 * Documento CDA2 del Profilo Sanitario Sintetico (tappa 11). Struttura e codici dall'esempio
 * ufficiale del Ministero (`it-fse-support`, `doc/esempi/CDA/PSS.xml`) e dallo schematron 4.0;
 * i codici delle tabelle sono nei dizionari copiati in `fse-ufficiale/` (D131). Il documento si
 * controlla con lo schematron ufficiale prima di uscire (D132).
 *
 * Qui solo la scrittura: che cosa entra nel Profilo lo decide la composizione (dominio), con le
 * voci oscurate sempre fuori (DM 7/9/2023, art. 4, c. 3) e la verifica del medico.
 */

import { createHash } from 'node:crypto';

export interface InstanceId {
  root: string;
  extension: string;
}

/** Indirizzo con i codici ISTAT: «100» è l'Italia (come nell'esempio ufficiale). */
export interface CdaAddress {
  /** Codice ISTAT del comune (sei cifre), per «censusTract». */
  istatCode: string;
  city: string;
  /** Sigla della provincia. */
  province?: string | null;
  postalCode?: string | null;
  street?: string | null;
}

export interface CdaPerson {
  fiscalCode: string;
  firstName: string;
  lastName: string;
}

export interface CdaTelecoms {
  phone?: string | null;
  email?: string | null;
  pec?: string | null;
}

export type CdaStatus = 'active' | 'completed';

export interface CdaAllergy {
  id: string;
  /**
   * Tipo dal dizionario ActCode (ObservationIntoleranceType): ALG, DALG, FALG, EALG, DINT…
   * `label` è il nome in italiano per il testo leggibile; il codice resta quello ufficiale.
   */
  type: { code: string; display: string; label?: string };
  /** Agente: codice AIC, ATC o del dizionario degli allergeni; senza codice, solo il testo. */
  agent: { code: string; system: 'AIC' | 'ATC' | 'ALLERGENI'; display: string } | { text: string };
  status: 'active' | 'inactive';
  onsetOn?: string | null;
  endOn?: string | null;
  criticality?: 'L' | 'M' | 'H' | null;
  /** Reazione e note, in chiaro (sezione «Note e commenti»). */
  comment?: string | null;
}

export interface CdaTherapy {
  id: string;
  drug: { aic?: string | null; atc?: string | null; name: string; atcName?: string | null };
  /** Via di somministrazione, codice HL7 RouteOfAdministration; `label` in italiano per la lettura. */
  route: { code: string; display: string; label?: string };
  startOn: string;
  endOn?: string | null;
  status: CdaStatus;
  /** Come si prende, in chiaro. */
  dosage?: string | null;
}

export interface CdaProblem {
  id: string;
  /** ICD-9-CM, oppure dizionario «Organi mancanti» (ICD-10). */
  code: { code: string; system: 'ICD9CM' | 'ORGANI_MANCANTI'; display: string };
  text: string;
  /**
   * Stato clinico nel Profilo: il Ministero ha due codici, attivo e non attivo (dizionario
   * 2.16.840.1.113883.2.9.77.22.11.11); «resolved» è un problema non attivo chiuso, con la data di
   * risoluzione (D313).
   */
  state: 'active' | 'inactive' | 'resolved';
  /** La parola dello stato in cartella, per la tabella leggibile (Ricorrente, Non attivo…). */
  stateLabel?: string;
  chronic: boolean;
  onsetOn?: string | null;
  resolvedOn?: string | null;
}

/** La parola dello stato del problema nella tabella leggibile. */
const problemStateText = (p: CdaProblem) =>
  p.stateLabel ??
  (p.state === 'active' ? 'Attivo' : p.state === 'inactive' ? 'Non attivo' : 'Risolto');

export interface CdaFamilyCondition {
  id: string;
  /** Parentela, codice RoleCode HL7 (FTH, MTH, SIS…). */
  relative: { code: string; display: string; sex?: 'M' | 'F' | null };
  /** Patologia in ICD-9-CM. */
  code: { code: string; display: string };
  text: string;
  onsetAge?: number | null;
  /** Quando è stata rilevata l'anamnesi (effectiveTime, guida HL7 Italia; D351). */
  recordedOn?: string | null;
}

export interface CdaVital {
  id: string;
  /** Codice LOINC (peso, altezza, BMI, pressione). */
  loinc: string;
  label: string;
  value: string;
  /** Unità UCUM. */
  unit: string;
  measuredOn: string;
}

export interface CdaLifestyle {
  id: string;
  loinc: string;
  label: string;
  text: string;
  recordedOn: string;
}

/** Esenzione dal ticket (sezione Esenzioni, 57827-8). */
export interface CdaExemption {
  id: string;
  code: string;
  /** OID del catalogo: quello nazionale (EXEMPTION_CATALOG) o quello della regione. */
  codeSystem: string;
  /** Descrizione del catalogo in vigore; senza, il codice va da solo (non se ne inventa una). */
  display: string | null;
  fromOn: string | null;
  /** Fine della validità: nel codice solo per un'esenzione chiusa (schematron 4.0, b294). */
  toOn: string | null;
  /** Ancora valida alla data del documento. */
  active: boolean;
}

/** Vaccinazione (sezione Vaccinazioni, 11369-6). */
export interface CdaVaccination {
  id: string;
  /**
   * Il vaccino in AIC (con l'ATC come traduzione, b124) o in ATC; altrimenti il nome scritto in
   * cartella (D310).
   */
  vaccine:
    | { code: string; system: 'AIC' | 'ATC'; display: string; atc?: string | null }
    | { text: string };
  givenOn: string | null;
  lot: string | null;
  doseNumber: number | null;
  comment: string | null;
}

/**
 * Gravidanze e parto (10162-6): una voce dell'anamnesi, il testo e i numeri della storia ostetrica
 * con i codici LOINC del value set della guida (D310).
 */
export interface CdaPregnancyNote {
  id: string;
  text: string;
  recordedOn: string;
  counts?: { code: string; display: string; value: number }[];
}

/** Un valore di un esame di laboratorio (sezione Indagini diagnostiche e esami, 30954-2). */
export interface CdaLabResult {
  id: string;
  analyte: string;
  value: string;
  unit: string | null;
  referenceLow: string | null;
  referenceHigh: string | null;
  referenceText: string | null;
  performedOn: string;
  /** L'esame nel dizionario LOINC del Ministero (D310). */
  loinc?: { code: string; display: string } | null;
  /** L'unità, se è un codice UCUM del Ministero: con un valore numerico va come PQ (D310). */
  ucum?: boolean;
}

export interface PssCdaInput {
  document: {
    id: InstanceId;
    /**
     * Chi assegna la radice degli identificativi dei documenti (assigningAuthorityName dell'id,
     * richiesto dalla guida HL7 Italia del 25/05/2026, D351).
     */
    idAuthority?: string | null;
    setId: InstanceId;
    version: number;
    /** Versione precedente sostituita da questa (relatedDocument RPLC). */
    replaces?: InstanceId | null;
    createdAt: Date;
    confidentiality: 'N' | 'R' | 'V';
  };
  patient: CdaPerson & {
    sex: 'M' | 'F';
    birthDate: string;
    /** Comune di nascita in Italia; per i nati all'estero si scrive solo lo Stato. */
    birthPlace?: CdaAddress | null;
    address?: CdaAddress | null;
  };
  author: CdaPerson & { prefix?: string | null; telecoms: CdaTelecoms; time: Date };
  custodian: {
    id: InstanceId;
    name: string;
    address: CdaAddress;
  };
  legalAuthenticatorTime: Date;
  /** Momento a cui si riferisce il profilo (documentationOf/serviceEvent). */
  serviceTime: Date;
  allergies: CdaAllergy[] | { absent: 'no-known-allergies' | 'no-allergy-info' };
  therapies: CdaTherapy[] | { absent: 'no-known-medications' | 'no-medication-info' };
  problems: CdaProblem[] | { absent: 'no-known-problems' | 'no-problem-info' };
  familyHistory: CdaFamilyCondition[] | { absent: 'no-known-problems' | 'no-problem-info' };
  vitals: CdaVital[];
  lifestyle: CdaLifestyle[];
  motorCapacity?: { code: string; display: string; since: string } | null;
  exemptions?: CdaExemption[];
  vaccinations?: CdaVaccination[];
  pregnancies?: CdaPregnancyNote[];
  labResults?: CdaLabResult[];
  /** Le sezioni che mancavano al caso 476 (D309). */
  devices?: CdaDevice[];
  carePlan?: CdaCarePlanActivity[];
  procedures?: CdaProcedure[];
  encounters?: CdaEncounter[];
  organDonation?: CdaOrganDonation | null;
  diseaseNetworks?: CdaDiseaseNetwork[];
}

/* Le sezioni che mancavano al caso 476 (D309) ---------------------------------------------- */

/** Protesi, impianto o ausilio: il codice CND e la data di impianto o di fornitura, se si sa. */
export interface CdaDevice {
  id: string;
  cnd: { code: string; display: string };
  /** Il testo del medico, o la descrizione CND. */
  text: string;
  suppliedOn: string | null;
}

/** Visita o ricovero, con il tipo dal dizionario EncounterCode_PSSIT. */
export interface CdaEncounter {
  id: string;
  type: { code: string; display: string };
  facility: string | null;
  fromOn: string;
  toOn: string | null;
  reason: string | null;
}

/** Stato di un atto come nel Profilo (ActStatus). */
export type CdaActStatus = 'active' | 'completed' | 'aborted' | 'suspended';

/** Intervento o procedura già fatti, con la diagnosi che li ha motivati e dove sono avvenuti. */
export interface CdaProcedure {
  id: string;
  /** Il codice ICD-9-CM della procedura; null se il medico non l'ha scelto. */
  code: { code: string; display: string } | null;
  text: string;
  status: Exclude<CdaActStatus, 'suspended'>;
  fromOn: string;
  toOn: string | null;
  reason: { code: string; display: string | null } | null;
  encounter: CdaEncounter | null;
}

/** Un'attività del piano di cura, ancora da fare (moodCode RQO). */
export type CdaCarePlanActivity = {
  id: string;
  text: string;
  fromOn: string;
  toOn: string | null;
} & (
  | { kind: 'medication'; drug: { aic: string; atc: string | null; name: string } }
  | { kind: 'encounter'; type: { code: string; display: string } }
  | { kind: 'procedure'; code: { code: string; display: string } | null }
  // L'esame da fare, con il codice LOINC (D310).
  | { kind: 'exam'; loinc: { code: string; display: string } }
);

/** La dichiarazione sulla donazione degli organi: la sezione ha solo il testo. */
export interface CdaOrganDonation {
  id: string;
  choice: 'consent' | 'refusal';
  declaredOn: string;
  where: string | null;
}

/** Appartenenza a una rete di patologia, con il codice della regione se c'è. */
export interface CdaDiseaseNetwork {
  id: string;
  network: { code: string; system: string; display: string } | { text: string };
  status: CdaActStatus;
  fromOn: string | null;
  toOn: string | null;
  comment: string | null;
}

/* ------------------------------------------------------------------------------------------ */
/* Codici (dall'esempio ufficiale, dallo schematron 4.0 e dai dizionari di fse-ufficiale/).    */

const OID = {
  loinc: '2.16.840.1.113883.6.1',
  icd9: '2.16.840.1.113883.6.103',
  aic: '2.16.840.1.113883.2.9.6.1.5',
  atc: '2.16.840.1.113883.6.73',
  allergens: '2.16.840.1.113883.2.9.77.22.11.2',
  missingOrgans: '2.16.840.1.113883.2.9.77.22.11.17',
  chronicity: '2.16.840.1.113883.2.9.77.22.11.10',
  clinicalStatus: '2.16.840.1.113883.2.9.77.22.11.11',
  authorCode: '2.16.840.1.113883.2.9.77.22.11.13',
  motorCapacity: '2.16.840.1.113883.2.9.77.22.11.15',
  actCode: '2.16.840.1.113883.5.4',
  /** Value set ObservationIntoleranceType: la guida v1.5 lo vuole per l'assenza di allergie (D281). */
  intoleranceType: '2.16.840.1.113883.1.11.19700',
  observationValue: '2.16.840.1.113883.5.1063',
  roleCode: '2.16.840.1.113883.5.111',
  gender: '2.16.840.1.113883.5.1',
  confidentiality: '2.16.840.1.113883.5.25',
  route: '2.16.840.1.113883.5.112',
  absentAllergies: '2.16.840.1.113883.11.22.9',
  absentMedications: '2.16.840.1.113883.11.22.15',
  absentProblems: '2.16.840.1.113883.11.22.17',
  fiscalCode: '2.16.840.1.113883.2.9.4.3.2',
  actCodeSystem: '2.16.840.1.113883.5.4',
  /** Classificazione Nazionale dei Dispositivi medici (b211). */
  cnd: '2.16.840.1.113883.2.9.6.1.48',
  /** Tipi di visita e di ricovero (b256), tutti codici anche di ActCode. */
  encounterCode: '2.16.840.1.113883.2.9.77.22.11.14',
  /** Il sistema delle sezioni italiane del Profilo: la sezione Reti di patologia (b65). */
  pssIt: '2.16.840.1.113883.2.9.5.2.8',
} as const;

/**
 * Catalogo nazionale delle esenzioni (schematron 4.0, b291). Il catalogo di una regione ha l'OID
 * 2.16.840.1.113883.2.9.2.[regione].6.22: lo dà il pacchetto della regione (regola 9).
 */
export const EXEMPTION_CATALOG = '2.16.840.1.113883.2.9.6.1.22';

const TPL = {
  document: '2.16.840.1.113883.2.9.10.1.4.1.1',
  allergies: '2.16.840.1.113883.2.9.10.1.4.2.1',
  therapies: '2.16.840.1.113883.2.9.10.1.4.2.2',
  problems: '2.16.840.1.113883.2.9.10.1.4.2.4',
  lifestyle: '2.16.840.1.113883.2.9.10.1.4.2.6',
  vitals: '2.16.840.1.113883.2.9.10.1.4.2.8',
  functional: '2.16.840.1.113883.2.9.10.1.4.2.13',
  family: '2.16.840.1.113883.2.9.10.1.4.2.16',
  allergyConcern: '2.16.840.1.113883.2.9.10.1.4.3.1.1',
  allergyObservation: '2.16.840.1.113883.2.9.10.1.4.3.1.3',
  allergyAbsent: '2.16.840.1.113883.2.9.10.1.4.3.1.4',
  criticality: '2.16.840.1.113883.2.9.10.1.4.3.1.5.3',
  status: '2.16.840.1.113883.2.9.10.1.4.3.1.6',
  comment: '2.16.840.1.113883.2.9.10.1.4.3.1.7',
  medication: '2.16.840.1.113883.2.9.10.1.4.3.2.1',
  medicationProduct: '2.16.840.1.113883.2.9.10.1.4.3.2.2',
  medicationAbsent: '2.16.840.1.113883.2.9.10.1.4.3.2.3',
  medicationMaterial: '2.16.840.1.113883.10.22.4.3',
  problemConcern: '2.16.840.1.113883.2.9.10.1.4.3.4.1',
  problemObservation: '2.16.840.1.113883.2.9.10.1.4.3.4.2',
  chronicity: '2.16.840.1.113883.2.9.10.1.4.3.4.5',
  lifestyleObservation: '2.16.840.1.113883.2.9.10.1.4.3.6.1',
  vitalObservation: '2.16.840.1.113883.2.9.10.1.4.3.8.2',
  functionalOrganizer: '2.16.840.1.113883.2.9.10.1.4.3.14.1',
  motorCapacity: '2.16.840.1.113883.2.9.10.1.4.3.14.2',
  familyOrganizer: '2.16.840.1.113883.2.9.10.1.4.3.16.1',
  familyObservation: '2.16.840.1.113883.2.9.10.1.4.3.16.2',
  familyAge: '2.16.840.1.113883.2.9.10.1.4.3.16.3',
  familyAbsent: '2.16.840.1.113883.2.9.10.1.4.3.16.4',
  vaccinations: '2.16.840.1.113883.2.9.10.1.4.2.3',
  pregnancies: '2.16.840.1.113883.2.9.10.1.4.2.7',
  labResults: '2.16.840.1.113883.2.9.10.1.4.2.14',
  exemptions: '2.16.840.1.113883.2.9.10.1.4.2.17',
  vaccination: '2.16.840.1.113883.2.9.10.1.4.3.3.1',
  vaccineProduct: '2.16.840.1.113883.2.9.10.1.4.3.3.2',
  vaccineDose: '2.16.840.1.113883.2.9.10.1.4.3.3.4',
  pregnancyObservation: '2.16.840.1.113883.2.9.10.1.4.3.7.1',
  // Gli stessi dello stato funzionale: lo schematron 4.0 li vuole così anche per gli esami
  // (b278, b283), e li controlla sezione per sezione.
  labOrganizer: '2.16.840.1.113883.2.9.10.1.4.3.14.1',
  labObservation: '2.16.840.1.113883.2.9.10.1.4.3.14.2',
  exemption: '2.16.840.1.113883.2.9.10.1.4.3.17.1',
  devices: '2.16.840.1.113883.2.9.10.1.4.2.9',
  carePlan: '2.16.840.1.113883.2.9.10.1.4.2.10',
  procedures: '2.16.840.1.113883.2.9.10.1.4.2.11',
  encounters: '2.16.840.1.113883.2.9.10.1.4.2.12',
  organDonation: '2.16.840.1.113883.2.9.10.1.4.2.15',
  diseaseNetworks: '2.16.840.1.113883.2.9.10.1.4.2.18',
  device: '2.16.840.1.113883.2.9.10.1.4.3.9.1',
  carePlanObservation: '2.16.840.1.113883.2.9.10.1.4.3.10.1',
  carePlanMedication: '2.16.840.1.113883.2.9.10.1.4.3.10.2',
  carePlanProcedure: '2.16.840.1.113883.2.9.10.1.4.3.10.3',
  carePlanEncounter: '2.16.840.1.113883.2.9.10.1.4.3.10.4',
  procedure: '2.16.840.1.113883.2.9.10.1.4.3.11.1',
  encounter: '2.16.840.1.113883.2.9.10.1.4.3.12.1',
  diseaseNetwork: '2.16.840.1.113883.2.9.10.1.4.3.18.1',
} as const;

/**
 * Versione della guida nel templateId del documento: la v1.5 di HL7 Italia, come il titolo dello
 * schematron 4.0 del Ministero (D281). Il Gateway sceglie schematron e trasformazione dalla radice
 * del modello, non da questa versione.
 */
export const PSS_TEMPLATE_VERSION = '1.5';
export const PSS_LOINC = '60591-5';

const ABSENT_LABELS: Record<string, string> = {
  'no-known-allergies': 'No known allergies',
  'no-allergy-info': 'No information about allergies',
  'no-known-medications': 'No known medications',
  'no-medication-info': 'No information about medications',
  'no-known-problems': 'No known problems',
  'no-problem-info': 'No information about current problems',
};
const ABSENT_TEXT: Record<string, string> = {
  'no-known-allergies': 'Nessuna allergia nota.',
  'no-allergy-info': 'Nessuna informazione sulle allergie.',
  'no-known-medications': 'Nessuna terapia nota.',
  'no-medication-info': 'Nessuna informazione sulle terapie.',
  'no-known-problems': 'Nessun problema noto.',
  'no-problem-info': 'Nessuna informazione.',
};
const CRITICALITY = { L: 'Low', M: 'Moderate', H: 'High' } as const;
const CRITICALITY_IT = { L: 'bassa', M: 'moderata', H: 'alta' } as const;

/* ------------------------------------------------------------------------------------------ */

const XML_TEXT: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };
const XML_ATTR: Record<string, string> = { ...XML_TEXT, '"': '&quot;' };
/** Testo per un elemento XML. */
export const xmlText = (v: string) => v.replace(/[&<>]/g, (c) => XML_TEXT[c]!);
/** Testo per un attributo XML. */
export const xmlAttr = (v: string) => v.replace(/[&<>"]/g, (c) => XML_ATTR[c]!);

/** Data e ora nel fuso di Roma, nel formato HL7 TS: «20261118103000+0100». */
export function hl7Time(d: Date): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Rome',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
      timeZoneName: 'longOffset',
    })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  const offset = /GMT([+-])(\d{2}):?(\d{2})?/.exec(parts.timeZoneName ?? '');
  const zone = offset ? `${offset[1]}${offset[2]}${offset[3] ?? '00'}` : '+0000';
  return `${parts.year}${parts.month}${parts.day}${parts.hour}${parts.minute}${parts.second}${zone}`;
}

/** Data «AAAA-MM-GG» nel formato HL7 a precisione di giorno. */
export const hl7Date = (iso: string) => iso.slice(0, 10).replaceAll('-', '');

const attrs = (a: Record<string, string | number | null | undefined>) =>
  Object.entries(a)
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
    .map(([k, v]) => ` ${k}="${xmlAttr(String(v))}"`)
    .join('');

const el = (name: string, a: Record<string, string | number | null | undefined>, body = '') =>
  body ? `<${name}${attrs(a)}>${body}</${name}>` : `<${name}${attrs(a)}/>`;

const tid = (root: string) => el('templateId', { root });
const ref = (id: string) => `<reference value="#${xmlAttr(id)}"/>`;
const lowHigh = (low?: string | null, high?: string | null) =>
  (low ? el('low', { value: low }) : el('low', { nullFlavor: 'UNK' })) +
  (high ? el('high', { value: high }) : '');

function addr(a: CdaAddress, use?: string): string {
  return el(
    'addr',
    { use },
    el('country', {}, '100') +
      (a.province ? el('county', {}, xmlText(a.province)) : '') +
      el('city', {}, xmlText(a.city)) +
      el('censusTract', {}, xmlText(a.istatCode)) +
      (a.postalCode ? el('postalCode', {}, xmlText(a.postalCode)) : '') +
      (a.street ? el('streetAddressLine', {}, xmlText(a.street)) : ''),
  );
}

/** Indirizzo completo per il paziente (lo schematron chiede tutti i campi, ERRORE-11). */
const completeAddress = (a: CdaAddress | null | undefined) =>
  a && a.postalCode && a.street ? a : null;

/**
 * Chi firma ha un solo recapito (guida HL7 Italia, «CDA AssignedEntity»; D351): la PEC, che ha
 * valore legale, poi la posta, poi il telefono.
 */
function oneTelecom(t: CdaTelecoms): string {
  if (t.pec) return el('telecom', { use: 'WP', value: `mailto:${t.pec}` });
  if (t.email) return el('telecom', { use: 'WP', value: `mailto:${t.email}` });
  return t.phone ? el('telecom', { use: 'WP', value: `tel:${t.phone.replace(/\s+/g, '')}` }) : '';
}

function telecoms(t: CdaTelecoms): string {
  return (
    (t.phone ? el('telecom', { use: 'WP', value: `tel:${t.phone.replace(/\s+/g, '')}` }) : '') +
    (t.email ? el('telecom', { use: 'WP', value: `mailto:${t.email}` }) : '') +
    (t.pec ? el('telecom', { use: 'WP', value: `mailto:${t.pec}` }) : '')
  );
}

function name(p: CdaPerson, prefix?: string | null): string {
  return el(
    'name',
    {},
    el('family', {}, xmlText(p.lastName)) +
      el('given', {}, xmlText(p.firstName)) +
      (prefix ? el('prefix', {}, xmlText(prefix)) : ''),
  );
}

const cfId = (cf: string) =>
  el('id', { root: OID.fiscalCode, extension: cf, assigningAuthorityName: 'MEF' });

/** Identificativo di una voce: la radice è l'identificativo della voce in cartella. */
const entryId = (id: string) => el('id', { root: id });

/** Spazio dei nomi del programma per gli identificativi che ricava (UUID scelto una volta). */
const ID_NAMESPACE = Buffer.from('6f1c2a4e8d3b4f0a9c5e7b21d4a8e3f6', 'hex');

/**
 * Identificativo ricavato dal nome, sempre lo stesso: UUID della versione 5 (RFC 9562, SHA-1).
 * La guida v1.5 vuole in ogni `id` un OID o un UUID (D281): servono per le osservazioni dentro le
 * voci e per le voci di assenza, che in cartella non hanno un identificativo loro.
 */
export function derivedUuid(name: string): string {
  const h = createHash('sha1').update(ID_NAMESPACE).update(name, 'utf8').digest('hex');
  const variant = ((parseInt(h[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
/** L'osservazione dentro una voce: dall'identificativo della voce. */
const observationId = (entry: string) => el('id', { root: derivedUuid(`${entry}/osservazione`) });
/** Una voce di assenza: dall'identificativo del documento. */
const absenceId = (doc: string, what: string) => el('id', { root: derivedUuid(`${doc}/${what}`) });

function section(
  key: string,
  template: string,
  code: string,
  display: string,
  title: string,
  text: string,
  entries: string,
): string {
  return el(
    'component',
    {},
    el(
      'section',
      { ID: key },
      tid(template) +
        el('code', { code, codeSystem: OID.loinc, codeSystemName: 'LOINC', displayName: display }) +
        el('title', {}, xmlText(title)) +
        el('text', {}, text) +
        entries,
    ),
  );
}

/** Data del testo leggibile, come la legge un medico italiano: 2026-11-18 → 18/11/2026. */
export function itDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

/** Unità UCUM come si scrivono per chi legge (il valore codificato resta in UCUM). */
const UCUM_LABELS: Record<string, string> = { 'mm[Hg]': 'mmHg', 'kg/m2': 'kg/m²' };
export const unitLabel = (ucum: string) => UCUM_LABELS[ucum] ?? ucum;

/** Cella con il suo ID, per una voce che rimanda proprio a quel testo (D322). */
type Cell = string | { id: string; text: string };

/** Cella con l'ID solo se ha un testo: un rimando a un testo vuoto non serve. */
const cellWithId = (id: string, text: string | null | undefined): Cell =>
  text ? { id, text } : (text ?? '');

/**
 * Tabella del testo leggibile; la prima colonna porta l'ID richiamato dalle voci, e una cella
 * con il suo ID porta il testo a cui rimanda un'altra parte della voce (la reazione di
 * un'allergia, il valore di uno stile di vita, come si prende un farmaco, il motivo di una
 * visita): così chi legge il documento ritrova ogni testo dal rimando, non dalla colonna.
 */
function table(head: string[], rows: { id: string; cells: Cell[] }[]): string {
  return el(
    'table',
    {},
    el('thead', {}, el('tr', {}, head.map((h) => el('th', {}, xmlText(h))).join(''))) +
      el(
        'tbody',
        {},
        rows
          .map((r) =>
            el(
              'tr',
              {},
              r.cells
                .map((c, i) =>
                  el(
                    'td',
                    {},
                    typeof c !== 'string'
                      ? el('content', { ID: c.id }, xmlText(c.text))
                      : i === 0
                        ? el('content', { ID: r.id }, xmlText(c))
                        : xmlText(c),
                  ),
                )
                .join(''),
            ),
          )
          .join(''),
      ),
  );
}

/**
 * Lo stato clinico resta nel dizionario 11.11 (D351): la guida HL7 Italia vuole LOINC per i
 * problemi e 11.7 per le allergie, ma le risposte «LA» non sono nel dizionario LOINC del Gateway
 * e lo schematron 4.0 non ammette 11.7 (b89).
 */
const statusObservation = (refId: string, active: boolean) =>
  el(
    'entryRelationship',
    { typeCode: 'REFR', inversionInd: 'false' },
    el(
      'observation',
      { classCode: 'OBS', moodCode: 'EVN' },
      tid(TPL.status) +
        el('code', {
          code: '33999-4',
          codeSystem: OID.loinc,
          codeSystemName: 'LOINC',
          displayName: 'Stato',
        }) +
        el('text', {}, ref(refId)) +
        el('statusCode', { code: 'completed' }) +
        el('value', {
          'xsi:type': 'CE',
          code: active ? 'LA16666-2' : 'LA18632-2',
          codeSystem: OID.clinicalStatus,
          displayName: active ? 'Active' : 'Inactive',
        }),
    ),
  );

const commentAct = (refId: string) =>
  el(
    'entryRelationship',
    { typeCode: 'SUBJ', inversionInd: 'true' },
    el(
      'act',
      { classCode: 'ACT', moodCode: 'EVN' },
      tid(TPL.comment) +
        el('code', {
          code: '48767-8',
          codeSystem: OID.loinc,
          codeSystemName: 'LOINC',
          displayName: 'Annotation Comment',
        }) +
        el('text', {}, ref(refId)) +
        el('statusCode', { code: 'completed' }),
    ),
  );

/* ------------------------------------------------------------------------------------------ */
/* Sezioni                                                                                     */

function allergiesSection(input: PssCdaInput['allergies'], doc: string): string {
  if (!Array.isArray(input)) {
    const refId = 'all-assenza';
    const entry = el(
      'entry',
      {},
      el(
        'act',
        { classCode: 'ACT', moodCode: 'EVN' },
        tid(TPL.allergyConcern) +
          absenceId(doc, 'allergie-assenza') +
          el('code', { nullFlavor: 'NA' }) +
          el('statusCode', { code: 'active' }) +
          el('effectiveTime', {}, lowHigh(null)) +
          el(
            'entryRelationship',
            { typeCode: 'SUBJ' },
            el(
              'observation',
              { classCode: 'OBS', moodCode: 'EVN' },
              tid(TPL.allergyAbsent) +
                absenceId(doc, 'allergie-assenza/osservazione') +
                el('code', {
                  code: 'OINT',
                  codeSystem: OID.intoleranceType,
                  codeSystemName: 'ObservationIntoleranceType',
                  displayName: 'intolerance',
                }) +
                el('text', {}, ref(refId)) +
                el('statusCode', { code: 'completed' }) +
                el('effectiveTime', {}, lowHigh(null)) +
                el(
                  'value',
                  {
                    'xsi:type': 'CD',
                    code: input.absent,
                    codeSystem: OID.absentAllergies,
                    displayName: ABSENT_LABELS[input.absent],
                  },
                  el('originalText', {}, ref(refId)),
                ),
            ),
          ),
      ),
    );
    return section(
      'ALLERGIE_INTOLLERANZE',
      TPL.allergies,
      '48765-2',
      'Allergie, Reazioni Avverse',
      'Allergie e Intolleranze',
      el('paragraph', {}, el('content', { ID: refId }, xmlText(ABSENT_TEXT[input.absent]!))),
      entry,
    );
  }
  const rows = input.map((a, i) => ({
    id: `all-${i + 1}`,
    cells: [
      'text' in a.agent ? a.agent.text : a.agent.display,
      a.type.label ?? a.type.display,
      a.status === 'active' ? 'Attiva' : 'Non attiva',
      a.criticality ? CRITICALITY_IT[a.criticality] : '',
      cellWithId(`all-${i + 1}-nota`, a.comment),
    ],
  }));
  const entries = input
    .map((a, i) => {
      const refId = `all-${i + 1}`;
      const agent =
        'text' in a.agent
          ? el('code', { nullFlavor: 'NI' }, el('originalText', {}, ref(refId)))
          : el(
              'code',
              {
                code: a.agent.code,
                codeSystem:
                  a.agent.system === 'AIC'
                    ? OID.aic
                    : a.agent.system === 'ATC'
                      ? OID.atc
                      : OID.allergens,
                displayName: a.agent.display,
              },
              el('originalText', {}, ref(refId)),
            );
      const completed = a.status === 'inactive';
      return el(
        'entry',
        {},
        el(
          'act',
          { classCode: 'ACT', moodCode: 'EVN' },
          tid(TPL.allergyConcern) +
            entryId(a.id) +
            el('code', { nullFlavor: 'NA' }) +
            el('statusCode', { code: completed ? 'completed' : 'active' }) +
            el(
              'effectiveTime',
              {},
              lowHigh(
                a.onsetOn ? hl7Date(a.onsetOn) : null,
                completed ? hl7Date(a.endOn ?? a.onsetOn ?? '') || null : null,
              ),
            ) +
            el(
              'entryRelationship',
              { typeCode: 'SUBJ' },
              el(
                'observation',
                { classCode: 'OBS', moodCode: 'EVN' },
                tid(TPL.allergyObservation) +
                  observationId(a.id) +
                  el('code', {
                    code: '52473-6',
                    codeSystem: OID.loinc,
                    codeSystemName: 'LOINC',
                    displayName: 'Allergia o causa della reazione',
                  }) +
                  el('text', {}, ref(refId)) +
                  el('statusCode', { code: 'completed' }) +
                  el('effectiveTime', {}, lowHigh(a.onsetOn ? hl7Date(a.onsetOn) : null)) +
                  el('value', {
                    'xsi:type': 'CD',
                    code: a.type.code,
                    codeSystem: OID.actCode,
                    codeSystemName: 'ObservationIntoleranceType',
                    displayName: a.type.display,
                  }) +
                  el(
                    'participant',
                    { typeCode: 'CSM' },
                    el(
                      'participantRole',
                      { classCode: 'MANU' },
                      el('playingEntity', { classCode: 'MMAT' }, agent),
                    ),
                  ) +
                  (a.criticality
                    ? el(
                        'entryRelationship',
                        { typeCode: 'SUBJ', inversionInd: 'true' },
                        el(
                          'observation',
                          { classCode: 'OBS', moodCode: 'EVN' },
                          tid(TPL.criticality) +
                            el('code', {
                              code: 'SEV',
                              codeSystem: OID.actCode,
                              codeSystemName: 'ActCode',
                              displayName: 'Criticality',
                            }) +
                            el('text', {}, ref(refId)) +
                            el('statusCode', { code: 'completed' }) +
                            el('value', {
                              'xsi:type': 'CD',
                              code: a.criticality,
                              codeSystem: OID.observationValue,
                              codeSystemName: 'ObservationValue',
                              displayName: CRITICALITY[a.criticality],
                            }),
                        ),
                      )
                    : '') +
                  statusObservation(refId, a.status === 'active') +
                  (a.comment ? commentAct(`${refId}-nota`) : ''),
              ),
            ),
        ),
      );
    })
    .join('');
  return section(
    'ALLERGIE_INTOLLERANZE',
    TPL.allergies,
    '48765-2',
    'Allergie, Reazioni Avverse',
    'Allergie e Intolleranze',
    table(['Agente', 'Tipo', 'Stato', 'Criticità', 'Reazione e note'], rows),
    entries,
  );
}

function therapiesSection(input: PssCdaInput['therapies'], doc: string): string {
  const title = 'Terapie farmacologiche';
  if (!Array.isArray(input)) {
    const refId = 'ter-assenza';
    const entry = el(
      'entry',
      {},
      el(
        'substanceAdministration',
        { classCode: 'SBADM', moodCode: 'EVN' },
        tid(TPL.medicationAbsent) +
          absenceId(doc, 'terapie-assenza') +
          el('code', {
            code: input.absent,
            codeSystem: OID.absentMedications,
            displayName: ABSENT_LABELS[input.absent],
          }) +
          el('text', {}, ref(refId)) +
          el('statusCode', { code: 'completed' }) +
          el('effectiveTime', { 'xsi:type': 'IVL_TS' }, lowHigh(null)) +
          el(
            'consumable',
            {},
            el(
              'manufacturedProduct',
              {},
              el('manufacturedMaterial', {}, el('code', { nullFlavor: 'NA' })),
            ),
          ),
      ),
    );
    return section(
      'TERAPIE_FARMACOLOGICHE',
      TPL.therapies,
      '10160-0',
      'HISTORY OF MEDICATION USE',
      title,
      el('paragraph', {}, el('content', { ID: refId }, xmlText(ABSENT_TEXT[input.absent]!))),
      entry,
    );
  }
  const rows = input.map((t, i) => ({
    id: `ter-${i + 1}`,
    cells: [
      t.drug.name,
      t.drug.aic ?? '',
      t.drug.atc ?? '',
      cellWithId(`ter-${i + 1}-pos`, t.dosage),
      t.route.label ?? t.route.display,
      `dal ${itDate(t.startOn)}${t.endOn ? ` al ${itDate(t.endOn)}` : ''}`,
    ],
  }));
  const entries = input
    .map((t, i) => {
      const refId = `ter-${i + 1}`;
      const main = t.drug.aic
        ? {
            code: t.drug.aic,
            codeSystem: OID.aic,
            codeSystemName: 'AIC',
            displayName: t.drug.name,
          }
        : {
            code: t.drug.atc!,
            codeSystem: OID.atc,
            codeSystemName: 'ATC',
            displayName: t.drug.atcName ?? t.drug.name,
          };
      const translation =
        t.drug.aic && t.drug.atc
          ? el('translation', {
              code: t.drug.atc,
              codeSystem: OID.atc,
              codeSystemName: 'ATC',
              displayName: t.drug.atcName ?? t.drug.atc,
            })
          : '';
      return el(
        'entry',
        {},
        el(
          'substanceAdministration',
          { classCode: 'SBADM', moodCode: 'EVN' },
          tid(TPL.medication) +
            entryId(t.id) +
            // La descrizione della terapia (guida HL7 Italia, substanceAdministration/text): come
            // si prende, se scritto; il farmaco ha il suo rimando nel codice (D322).
            el('text', {}, ref(t.dosage ? `${refId}-pos` : refId)) +
            el('statusCode', { code: t.status }) +
            el(
              'effectiveTime',
              { 'xsi:type': 'IVL_TS' },
              lowHigh(
                hl7Date(t.startOn),
                t.status === 'completed' ? hl7Date(t.endOn ?? t.startOn) : null,
              ),
            ) +
            el('routeCode', {
              code: t.route.code,
              codeSystem: OID.route,
              codeSystemName: 'HL7 RouteOfAdministration',
              displayName: t.route.display,
            }) +
            el(
              'consumable',
              {},
              el(
                'manufacturedProduct',
                { classCode: 'MANU' },
                tid(TPL.medicationProduct) +
                  el(
                    'manufacturedMaterial',
                    {},
                    tid(TPL.medicationMaterial) +
                      el('code', main, el('originalText', {}, ref(refId)) + translation),
                  ),
              ),
            ),
        ),
      );
    })
    .join('');
  return section(
    'TERAPIE_FARMACOLOGICHE',
    TPL.therapies,
    '10160-0',
    'HISTORY OF MEDICATION USE',
    title,
    table(['Farmaco', 'AIC', 'ATC', 'Come si prende', 'Via', 'Periodo'], rows),
    entries,
  );
}

function problemsSection(input: PssCdaInput['problems'], doc: string): string {
  const title = 'Lista dei problemi';
  if (!Array.isArray(input)) {
    const refId = 'pro-assenza';
    const entry = el(
      'entry',
      {},
      el(
        'act',
        { classCode: 'ACT', moodCode: 'EVN' },
        tid(TPL.problemConcern) +
          absenceId(doc, 'problemi-assenza') +
          el('code', { nullFlavor: 'NA' }) +
          el('statusCode', { code: 'active' }) +
          el('effectiveTime', {}, lowHigh(null)) +
          el(
            'entryRelationship',
            { typeCode: 'SUBJ', inversionInd: 'false' },
            el(
              'observation',
              { classCode: 'OBS', moodCode: 'EVN' },
              tid(TPL.problemObservation) +
                absenceId(doc, 'problemi-assenza/osservazione') +
                el('code', {
                  code: '75326-9',
                  codeSystem: OID.loinc,
                  codeSystemName: 'LOINC',
                  displayName: 'Problem',
                }) +
                el('text', {}, ref(refId)) +
                el('statusCode', { code: 'completed' }) +
                el('effectiveTime', {}, lowHigh(null)) +
                el(
                  'value',
                  {
                    'xsi:type': 'CD',
                    code: input.absent,
                    codeSystem: OID.absentProblems,
                    displayName: ABSENT_LABELS[input.absent],
                  },
                  el('originalText', {}, ref(refId)),
                ),
            ),
          ),
      ),
    );
    return section(
      'LISTA_PROBLEMI',
      TPL.problems,
      '11450-4',
      'Lista dei Problemi',
      title,
      el('paragraph', {}, el('content', { ID: refId }, xmlText(ABSENT_TEXT[input.absent]!))),
      entry,
    );
  }
  const rows = input.map((p, i) => ({
    id: `pro-${i + 1}`,
    cells: [
      p.text,
      p.code.code,
      problemStateText(p),
      p.chronic ? 'Cronico' : 'Acuto',
      p.onsetOn ? itDate(p.onsetOn) : '',
    ],
  }));
  const entries = input
    .map((p, i) => {
      const refId = `pro-${i + 1}`;
      const resolved = p.state === 'resolved';
      const low = p.onsetOn ? hl7Date(p.onsetOn) : null;
      const high = resolved ? hl7Date(p.resolvedOn ?? p.onsetOn ?? '') || null : null;
      return el(
        'entry',
        {},
        el(
          'act',
          { classCode: 'ACT', moodCode: 'EVN' },
          tid(TPL.problemConcern) +
            entryId(p.id) +
            el('code', { nullFlavor: 'NA' }) +
            el('statusCode', { code: resolved ? 'completed' : 'active' }) +
            el('effectiveTime', {}, lowHigh(low, high)) +
            el(
              'entryRelationship',
              { typeCode: 'SUBJ', inversionInd: 'false' },
              el(
                'observation',
                { classCode: 'OBS', moodCode: 'EVN' },
                tid(TPL.problemObservation) +
                  observationId(p.id) +
                  el('code', {
                    code: '75326-9',
                    codeSystem: OID.loinc,
                    codeSystemName: 'LOINC',
                    displayName: 'Problem',
                  }) +
                  el('text', {}, ref(refId)) +
                  el('statusCode', { code: 'completed' }) +
                  el('effectiveTime', {}, lowHigh(low, high)) +
                  el(
                    'value',
                    {
                      'xsi:type': 'CD',
                      code: p.code.code,
                      codeSystem: p.code.system === 'ICD9CM' ? OID.icd9 : OID.missingOrgans,
                      codeSystemName:
                        p.code.system === 'ICD9CM' ? 'ICD-9CM' : 'OrganiMancanti_ICD10_PSSIT',
                      displayName: p.code.display,
                    },
                    el('originalText', {}, ref(refId)),
                  ) +
                  statusObservation(refId, p.state === 'active') +
                  el(
                    'entryRelationship',
                    { typeCode: 'REFR', inversionInd: 'false' },
                    el(
                      'observation',
                      { classCode: 'OBS', moodCode: 'EVN' },
                      tid(TPL.chronicity) +
                        el('code', {
                          code: '89261-2',
                          codeSystem: OID.loinc,
                          codeSystemName: 'LOINC',
                          displayName: 'Clinical Course',
                        }) +
                        el('text', {}, ref(refId)) +
                        el('statusCode', { code: 'completed' }) +
                        el('value', {
                          'xsi:type': 'CE',
                          code: p.chronic ? 'LA28752-6' : 'LA18821-1',
                          codeSystem: OID.chronicity,
                          displayName: p.chronic ? 'Chronic' : 'Acute',
                        }),
                    ),
                  ),
              ),
            ),
        ),
      );
    })
    .join('');
  return section(
    'LISTA_PROBLEMI',
    TPL.problems,
    '11450-4',
    'Lista dei Problemi',
    title,
    table(['Problema', 'Codice', 'Stato', 'Decorso', 'Dal'], rows),
    entries,
  );
}

function familySection(input: PssCdaInput['familyHistory'], doc: string): string {
  const title = 'Anamnesi familiare';
  if (!Array.isArray(input)) {
    const refId = 'fam-assenza';
    const entry = el(
      'entry',
      {},
      el(
        'observation',
        { classCode: 'OBS', moodCode: 'EVN' },
        tid(TPL.familyAbsent) +
          absenceId(doc, 'anamnesi-familiare-assenza') +
          el('code', {
            code: '10157-6',
            codeSystem: OID.loinc,
            codeSystemName: 'LOINC',
            displayName: 'Storia di malattie di membri familiari',
          }) +
          el('text', {}, ref(refId)) +
          el('statusCode', { code: 'completed' }) +
          el(
            'value',
            {
              'xsi:type': 'CD',
              code: input.absent,
              codeSystem: OID.absentProblems,
              displayName: ABSENT_LABELS[input.absent],
            },
            el('originalText', {}, ref(refId)),
          ),
      ),
    );
    return section(
      'ANAMNESI_FAMILIARE',
      TPL.family,
      '10157-6',
      'Storia di malattie di membri familiari',
      title,
      el('paragraph', {}, el('content', { ID: refId }, xmlText(ABSENT_TEXT[input.absent]!))),
      entry,
    );
  }
  const rows = input.map((f, i) => ({
    id: `fam-${i + 1}`,
    cells: [
      f.text,
      f.relative.display,
      f.code.code,
      f.onsetAge != null ? `${f.onsetAge} anni` : '',
    ],
  }));
  const entries = input
    .map((f, i) => {
      const refId = `fam-${i + 1}`;
      return el(
        'entry',
        {},
        el(
          'organizer',
          { classCode: 'CLUSTER', moodCode: 'EVN' },
          tid(TPL.familyOrganizer) +
            entryId(f.id) +
            el('code', {
              code: '10157-6',
              codeSystem: OID.loinc,
              codeSystemName: 'LOINC',
              displayName: 'Storia di malattie di membri familiari',
            }) +
            el('statusCode', { code: 'completed' }) +
            el(
              'subject',
              { typeCode: 'SBJ' },
              el(
                'relatedSubject',
                { classCode: 'PRS' },
                el('code', {
                  code: f.relative.code,
                  codeSystem: OID.roleCode,
                  codeSystemName: 'RoleCode',
                  displayName: f.relative.display,
                }) +
                  (f.relative.sex
                    ? el(
                        'subject',
                        {},
                        el('administrativeGenderCode', {
                          code: f.relative.sex,
                          codeSystem: OID.gender,
                          displayName: f.relative.sex === 'M' ? 'Maschio' : 'Femmina',
                        }),
                      )
                    : ''),
              ),
            ) +
            el(
              'component',
              {},
              el(
                'observation',
                { classCode: 'OBS', moodCode: 'EVN' },
                tid(TPL.familyObservation) +
                  observationId(f.id) +
                  el('code', {
                    code: '52797-8',
                    codeSystem: OID.loinc,
                    codeSystemName: 'LOINC',
                    displayName: 'Diagnosi codice ICD',
                  }) +
                  el('text', {}, ref(refId)) +
                  el('statusCode', { code: 'completed' }) +
                  // Il momento in cui è stata rilevata l'anamnesi; senza, «non noto».
                  (f.recordedOn
                    ? el('effectiveTime', { value: hl7Date(f.recordedOn) })
                    : el('effectiveTime', { nullFlavor: 'UNK' })) +
                  el(
                    'value',
                    {
                      'xsi:type': 'CD',
                      code: f.code.code,
                      codeSystem: OID.icd9,
                      codeSystemName: 'ICD-9CM',
                      displayName: f.code.display,
                    },
                    el('originalText', {}, ref(refId)),
                  ) +
                  (f.onsetAge != null
                    ? el(
                        'entryRelationship',
                        { typeCode: 'SUBJ' },
                        el(
                          'observation',
                          { classCode: 'OBS', moodCode: 'EVN' },
                          tid(TPL.familyAge) +
                            el('code', {
                              code: '35267-4',
                              codeSystem: OID.loinc,
                              codeSystemName: 'LOINC',
                              displayName: 'Età diagnosi patologia',
                            }) +
                            el('statusCode', { code: 'completed' }) +
                            el('value', { 'xsi:type': 'PQ', value: f.onsetAge, unit: 'a' }),
                        ),
                      )
                    : ''),
              ),
            ),
        ),
      );
    })
    .join('');
  return section(
    'ANAMNESI_FAMILIARE',
    TPL.family,
    '10157-6',
    'Storia di malattie di membri familiari',
    title,
    table(['Patologia', 'Parente', 'Codice', 'Età all’esordio'], rows),
    entries,
  );
}

function vitalsSection(input: CdaVital[]): string {
  if (!input.length) return '';
  const rows = input.map((v, i) => ({
    id: `par-${i + 1}`,
    cells: [v.label, `${v.value} ${unitLabel(v.unit)}`, itDate(v.measuredOn)],
  }));
  const entries = input
    .map((v, i) =>
      el(
        'entry',
        {},
        el(
          'observation',
          { classCode: 'OBS', moodCode: 'EVN' },
          tid(TPL.vitalObservation) +
            entryId(v.id) +
            el('code', {
              code: v.loinc,
              codeSystem: OID.loinc,
              codeSystemName: 'LOINC',
              displayName: v.label,
            }) +
            el('text', {}, ref(`par-${i + 1}`)) +
            el('statusCode', { code: 'completed' }) +
            el('effectiveTime', { value: hl7Date(v.measuredOn) }) +
            el('value', { 'xsi:type': 'PQ', value: v.value, unit: v.unit }),
        ),
      ),
    )
    .join('');
  return section(
    'PARAMETRI_VITALI',
    TPL.vitals,
    '8716-3',
    'Parametri vitali',
    'Parametri vitali',
    table(['Parametro', 'Valore', 'Data'], rows),
    entries,
  );
}

function lifestyleSection(input: CdaLifestyle[]): string {
  if (!input.length) return '';
  const rows = input.map((l, i) => ({
    id: `sti-${i + 1}`,
    cells: [l.label, cellWithId(`sti-${i + 1}-val`, l.text), itDate(l.recordedOn)],
  }));
  const entries = input
    .map((l, i) => {
      const refId = `sti-${i + 1}`;
      return el(
        'entry',
        {},
        el(
          'observation',
          { classCode: 'OBS', moodCode: 'EVN' },
          tid(TPL.lifestyleObservation) +
            entryId(l.id) +
            el('code', {
              code: l.loinc,
              codeSystem: OID.loinc,
              codeSystemName: 'LOINC',
              displayName: l.label,
            }) +
            el('text', {}, ref(refId)) +
            el('statusCode', { code: 'completed' }) +
            el('effectiveTime', { value: hl7Date(l.recordedOn) }) +
            el(
              'value',
              { 'xsi:type': 'CD', nullFlavor: 'OTH' },
              el('originalText', {}, ref(l.text ? `${refId}-val` : refId)),
            ),
        ),
      );
    })
    .join('');
  return section(
    'STILE_DI_VITA',
    TPL.lifestyle,
    '29762-2',
    'Stile di vita',
    'Stili di vita',
    table(['Fattore', 'Che cosa', 'Data'], rows),
    entries,
  );
}

function functionalSection(input: PssCdaInput['motorCapacity']): string {
  if (!input) return '';
  const refId = 'fun-1';
  const entry = el(
    'entry',
    { typeCode: 'DRIV' },
    el(
      'organizer',
      { classCode: 'BATTERY', moodCode: 'EVN' },
      tid(TPL.functionalOrganizer) +
        el('statusCode', { code: 'completed' }) +
        el(
          'component',
          {},
          el(
            'observation',
            { classCode: 'OBS', moodCode: 'EVN' },
            tid(TPL.motorCapacity) +
              el('code', {
                code: '75246-9',
                codeSystem: OID.loinc,
                codeSystemName: 'LOINC',
                displayName: 'Activity',
              }) +
              el('text', {}, ref(refId)) +
              el('statusCode', { code: 'completed' }) +
              el('effectiveTime', {}, el('low', { value: hl7Date(input.since) })) +
              el('value', {
                'xsi:type': 'CD',
                code: input.code,
                codeSystem: OID.motorCapacity,
                codeSystemName: 'CapacitàMotoria_PSSIT',
                displayName: input.display,
              }),
          ),
        ),
    ),
  );
  return section(
    'STATO_FUNZIONALE_PAZIENTE',
    TPL.functional,
    '47420-5',
    'Nota di valutazione dello stato funzionale',
    'Stato funzionale del paziente',
    el(
      'paragraph',
      {},
      el(
        'content',
        { ID: refId },
        xmlText(`Capacità motoria: ${input.display} (dal ${input.since}).`),
      ),
    ),
    entry,
  );
}

/* ------------------------------------------------------------------------------------------ */

/** Il documento CDA2 del Profilo Sanitario Sintetico, come testo XML. */
function exemptionsSection(input: CdaExemption[]): string {
  if (!input.length) return '';
  const rows = input.map((x, i) => ({
    id: `ese-${i + 1}`,
    cells: [
      x.display ?? 'Descrizione non nel catalogo',
      x.code,
      x.fromOn ? itDate(x.fromOn) : 'non nota',
      x.toOn ? itDate(x.toOn) : x.active ? 'in corso' : 'non nota',
    ],
  }));
  const entries = input
    .map((x) =>
      el(
        'entry',
        {},
        el(
          'act',
          { classCode: 'ACT', moodCode: 'EVN' },
          tid(TPL.exemption) +
            entryId(x.id) +
            el('code', { code: x.code, codeSystem: x.codeSystem, displayName: x.display }) +
            // L'atto della guida HL7 Italia non ha il testo (D351): la riga resta nella tabella.
            el('statusCode', { code: x.active ? 'active' : 'completed' }) +
            el(
              'effectiveTime',
              {},
              (x.fromOn
                ? el('low', { value: hl7Date(x.fromOn) })
                : el('low', { nullFlavor: 'UNK' })) +
                // Un'esenzione in corso non ha la fine nel codice (b294): la scadenza è nel testo.
                (!x.active
                  ? x.toOn
                    ? el('high', { value: hl7Date(x.toOn) })
                    : el('high', { nullFlavor: 'UNK' })
                  : ''),
            ),
        ),
      ),
    )
    .join('');
  return section(
    'ESENZIONI',
    TPL.exemptions,
    '57827-8',
    'Motivo di esenzione dal co-pagamento',
    'Esenzioni',
    table(['Esenzione', 'Codice', 'Dal', 'Al'], rows),
    entries,
  );
}

function vaccinationsSection(input: CdaVaccination[]): string {
  if (!input.length) return '';
  const name = (v: CdaVaccination) => ('text' in v.vaccine ? v.vaccine.text : v.vaccine.display);
  const rows = input.map((v, i) => ({
    id: `vac-${i + 1}`,
    cells: [
      name(v),
      v.givenOn ? itDate(v.givenOn) : 'non nota',
      v.doseNumber ? String(v.doseNumber) : '',
      v.lot ?? '',
      v.comment ?? '',
    ],
  }));
  const comments = input
    .map((v, i) => (v.comment ? { id: `vac-n-${i + 1}`, text: v.comment } : null))
    .filter((c): c is { id: string; text: string } => c !== null);
  const text =
    table(['Vaccino', 'Data', 'Dose', 'Lotto', 'Note'], rows) +
    comments.map((c) => el('paragraph', {}, el('content', { ID: c.id }, xmlText(c.text)))).join('');
  const entries = input
    .map((v, i) => {
      const refId = `vac-${i + 1}`;
      const material =
        'text' in v.vaccine
          ? el('code', { nullFlavor: 'OTH' }, el('originalText', {}, ref(refId)))
          : el(
              'code',
              {
                code: v.vaccine.code,
                codeSystem: v.vaccine.system === 'AIC' ? OID.aic : OID.atc,
                codeSystemName: v.vaccine.system,
                displayName: v.vaccine.display,
              },
              el('originalText', {}, ref(refId)) +
                // L'ATC del vaccino come traduzione dell'AIC (b124), come nel piano di cura.
                (v.vaccine.system === 'AIC' && v.vaccine.atc
                  ? el('translation', {
                      code: v.vaccine.atc,
                      codeSystem: OID.atc,
                      codeSystemName: 'WHO ATC',
                    })
                  : ''),
            );
      return el(
        'entry',
        {},
        el(
          'substanceAdministration',
          { classCode: 'SBADM', moodCode: 'EVN' },
          tid(TPL.vaccination) +
            entryId(v.id) +
            el('code', {
              code: 'IMMUNIZ',
              codeSystem: OID.actCodeSystem,
              codeSystemName: 'ActCode',
              displayName: 'Immunization',
            }) +
            el('text', {}, ref(refId)) +
            el('statusCode', { code: 'completed' }) +
            (v.givenOn
              ? el('effectiveTime', { value: hl7Date(v.givenOn) })
              : el('effectiveTime', { nullFlavor: 'UNK' })) +
            el(
              'consumable',
              { typeCode: 'CSM' },
              el(
                'manufacturedProduct',
                { classCode: 'MANU' },
                tid(TPL.vaccineProduct) +
                  el(
                    'manufacturedMaterial',
                    { classCode: 'MMAT', determinerCode: 'KIND' },
                    material +
                      (v.lot
                        ? el('lotNumberText', {}, xmlText(v.lot))
                        : el('lotNumberText', { nullFlavor: 'UNK' })),
                  ),
              ),
            ) +
            (v.doseNumber
              ? el(
                  'entryRelationship',
                  { typeCode: 'SUBJ' },
                  el(
                    'observation',
                    { classCode: 'OBS', moodCode: 'EVN' },
                    tid(TPL.vaccineDose) +
                      el('code', {
                        code: '30973-2',
                        codeSystem: OID.loinc,
                        codeSystemName: 'LOINC',
                        displayName: 'Numero dose',
                      }) +
                      el('statusCode', { code: 'completed' }) +
                      el('value', { 'xsi:type': 'INT', value: v.doseNumber }),
                  ),
                )
              : '') +
            (v.comment ? commentAct(`vac-n-${i + 1}`) : ''),
        ),
      );
    })
    .join('');
  return section(
    'VACCINAZIONI',
    TPL.vaccinations,
    '11369-6',
    'Storia di immunizzazioni',
    'Vaccinazioni',
    text,
    entries,
  );
}

function pregnanciesSection(input: CdaPregnancyNote[]): string {
  if (!input.length) return '';
  const rows = input.flatMap((g, i) => [
    ...(g.text ? [{ id: `grv-${i + 1}`, cells: [g.text, itDate(g.recordedOn)] }] : []),
    ...(g.counts ?? []).map((c, j) => ({
      id: `grv-${i + 1}-${j + 1}`,
      cells: [`${c.display}: ${c.value}`, itDate(g.recordedOn)],
    })),
  ]);
  const observation = (
    id: string,
    code: string,
    refId: string,
    recordedOn: string,
    value: string,
  ) =>
    el(
      'entry',
      {},
      el(
        'observation',
        { classCode: 'OBS', moodCode: 'EVN' },
        tid(TPL.pregnancyObservation) +
          id +
          code +
          el('text', {}, ref(refId)) +
          el('statusCode', { code: 'completed' }) +
          el('effectiveTime', { value: hl7Date(recordedOn) }) +
          value,
      ),
    );
  const entries = input
    .map(
      (g, i) =>
        (g.text
          ? observation(
              entryId(g.id),
              // Il testo dell'anamnesi non ha un codice del gruppo PregnancyObservation_PSSIT:
              // lo schematron 4.0 ammette UNK (b196).
              el('code', { nullFlavor: 'UNK' }),
              `grv-${i + 1}`,
              g.recordedOn,
              el('value', { 'xsi:type': 'ST' }, xmlText(g.text)),
            )
          : '') +
        (g.counts ?? [])
          .map((c, j) =>
            observation(
              el('id', { root: derivedUuid(`${g.id}/${c.code}`) }),
              // Un numero della storia ostetrica con il suo codice LOINC, come nell'esempio del
              // Ministero (11614-5 con un valore intero).
              el('code', {
                code: c.code,
                codeSystem: OID.loinc,
                codeSystemName: 'LOINC',
                displayName: c.display,
              }),
              `grv-${i + 1}-${j + 1}`,
              g.recordedOn,
              el('value', { 'xsi:type': 'INT', value: c.value }),
            ),
          )
          .join(''),
    )
    .join('');
  return section(
    'GRAVIDANZE_E_PARTO',
    TPL.pregnancies,
    '10162-6',
    'Storia di gravidanze',
    'Gravidanze e parto',
    table(['Annotazione', 'Data'], rows),
    entries,
  );
}

/** Il valore come lo scrive la cartella, con l'unità: le unità non sono sempre UCUM. */
const labValueText = (r: CdaLabResult) => [r.value, r.unit].filter(Boolean).join(' ');

/** Un numero scritto in cartella («5,6» o «5.6») come lo vuole il CDA2; altrimenti null. */
export function labNumber(text: string | null): string | null {
  const t = text?.trim() ?? '';
  return /^-?\d+(?:[.,]\d+)?$/.test(t) ? t.replace(',', '.') : null;
}

/** Il valore come PQ, se è un numero con un'unità UCUM (D310); altrimenti il testo. */
function labValue(r: CdaLabResult): string {
  const n = labNumber(r.value);
  return n && r.ucum && r.unit
    ? el('value', { 'xsi:type': 'PQ', value: n, unit: r.unit })
    : el('value', { 'xsi:type': 'ST' }, xmlText(labValueText(r)));
}

/** L'intervallo di riferimento: IVL_PQ con minimo e massimo numerici e UCUM (b288), o il testo. */
function labReference(r: CdaLabResult): string {
  const low = labNumber(r.referenceLow);
  const high = labNumber(r.referenceHigh);
  if (low && high && r.ucum && r.unit)
    return el(
      'referenceRange',
      { typeCode: 'REFV' },
      el(
        'observationRange',
        { classCode: 'OBS', moodCode: 'EVN.CRT' },
        el(
          'value',
          { 'xsi:type': 'IVL_PQ' },
          el('low', { value: low, unit: r.unit }) + el('high', { value: high, unit: r.unit }),
        ),
      ),
    );
  const range = labRange(r);
  return range
    ? el(
        'referenceRange',
        { typeCode: 'REFV' },
        el(
          'observationRange',
          { classCode: 'OBS', moodCode: 'EVN.CRT' },
          el('text', {}, xmlText(range)),
        ),
      )
    : '';
}

function labRange(r: CdaLabResult): string {
  if (r.referenceLow && r.referenceHigh)
    return `${r.referenceLow}–${r.referenceHigh}${r.unit ? ` ${r.unit}` : ''}`;
  return r.referenceText ?? '';
}

function labResultsSection(input: CdaLabResult[]): string {
  if (!input.length) return '';
  const rows = input.map((r, i) => ({
    id: `esa-${i + 1}`,
    cells: [r.analyte, labValueText(r), labRange(r), itDate(r.performedOn)],
  }));
  // Un gruppo per giorno: la cartella non ha il codice della batteria (b281: OTH).
  const days = new Map<string, number[]>();
  input.forEach((r, i) => days.set(r.performedOn, [...(days.get(r.performedOn) ?? []), i]));
  const entries = [...days.entries()]
    .map(([day, indexes]) =>
      el(
        'entry',
        {},
        el(
          'organizer',
          { classCode: 'BATTERY', moodCode: 'EVN' },
          tid(TPL.labOrganizer) +
            el('code', { nullFlavor: 'OTH' }) +
            el('statusCode', { code: 'completed' }) +
            el('effectiveTime', { value: hl7Date(day) }) +
            indexes
              .map((i) => {
                const r = input[i]!;
                const refId = `esa-${i + 1}`;
                return el(
                  'component',
                  {},
                  el(
                    'observation',
                    { classCode: 'OBS', moodCode: 'EVN' },
                    tid(TPL.labObservation) +
                      entryId(r.id) +
                      // L'esame con il codice LOINC se il medico l'ha scelto (D310), altrimenti
                      // «altro» con il nome scritto in cartella (b285).
                      (r.loinc
                        ? el(
                            'code',
                            {
                              code: r.loinc.code,
                              codeSystem: OID.loinc,
                              codeSystemName: 'LOINC',
                              displayName: r.loinc.display,
                            },
                            el('originalText', {}, ref(refId)),
                          )
                        : el('code', { nullFlavor: 'OTH' }, el('originalText', {}, ref(refId)))) +
                      el('statusCode', { code: 'completed' }) +
                      el('effectiveTime', { value: hl7Date(r.performedOn) }) +
                      labValue(r) +
                      // L'intervallo di riferimento è quello del laboratorio; nessun giudizio
                      // sul valore (regola 3): niente interpretationCode.
                      labReference(r),
                  ),
                );
              })
              .join(''),
        ),
      ),
    )
    .join('');
  return section(
    'INDAGINI_DIAGNOSTICHE_E_ESAMI_DI_LABORATORIO',
    TPL.labResults,
    '30954-2',
    'Test diagnostici rilevanti e/o dati di laboratorio',
    'Indagini diagnostiche e esami di laboratorio',
    table(['Esame', 'Valore', 'Riferimento', 'Data'], rows),
    entries,
  );
}

/* Le sezioni che mancavano al caso 476 (D309) ---------------------------------------------- */

/** Un periodo: il giorno se c'è solo l'inizio, altrimenti dal giorno al giorno. */
const period = (from: string, to: string | null) =>
  to && to !== from
    ? el(
        'effectiveTime',
        {},
        el('low', { value: hl7Date(from) }) + el('high', { value: hl7Date(to) }),
      )
    : el('effectiveTime', { value: hl7Date(from) });

/** Il tipo di visita o di ricovero: EncounterCode_PSSIT, o ActCode dove lo vuole il caso (CT23). */
const encounterCode = (t: { code: string; display: string }, system: 'pssit' | 'actCode') =>
  el('code', {
    code: t.code,
    codeSystem: system === 'pssit' ? OID.encounterCode : OID.actCode,
    codeSystemName: system === 'pssit' ? 'EncounterCode_PSST' : 'ActCode',
    displayName: t.display,
  });

/** Codice ICD-9-CM di una procedura, o il testo se il medico non l'ha scelto. */
const procedureCode = (c: { code: string; display: string } | null, refId: string) =>
  c
    ? el('code', {
        code: c.code,
        codeSystem: OID.icd9,
        codeSystemName: 'ICD-9-CM',
        displayName: c.display,
      })
    : el('code', { nullFlavor: 'OTH' }, el('originalText', {}, ref(refId)));

function devicesSection(input: CdaDevice[]): string {
  if (!input.length) return '';
  const rows = input.map((d, i) => ({
    id: `dsp-${i + 1}`,
    cells: [
      d.text,
      `${d.cnd.display} (CND ${d.cnd.code})`,
      d.suppliedOn ? itDate(d.suppliedOn) : 'non nota',
    ],
  }));
  const entries = input
    .map((d, i) =>
      el(
        'entry',
        {},
        el(
          'supply',
          { classCode: 'SPLY', moodCode: 'EVN' },
          // La fornitura della guida HL7 Italia ha solo modello, codice e data (D351): il rimando
          // alla descrizione sta nel codice, che la guida non chiude.
          tid(TPL.device) +
            el(
              'code',
              {
                code: d.cnd.code,
                codeSystem: OID.cnd,
                codeSystemName: 'CND',
                displayName: d.cnd.display,
              },
              el('originalText', {}, ref(`dsp-${i + 1}`)),
            ) +
            // Senza la data, «non nota» (b212).
            (d.suppliedOn
              ? el('effectiveTime', { value: hl7Date(d.suppliedOn) })
              : el('effectiveTime', { nullFlavor: 'UNK' })),
        ),
      ),
    )
    .join('');
  return section(
    'PROTESI_IMPIANTI_AUSILI',
    TPL.devices,
    '46264-8',
    'Storia d’uso di dispositivi medici',
    'Protesi, impianti e ausili',
    table(['Protesi, impianto o ausilio', 'Dispositivo', 'Impianto o fornitura'], rows),
    entries,
  );
}

function carePlanSection(input: CdaCarePlanActivity[]): string {
  if (!input.length) return '';
  const what = {
    medication: 'Terapia o vaccinazione',
    encounter: 'Visita o ricovero',
    procedure: 'Intervento o procedura',
    exam: 'Esame',
  };
  const rows = input.map((a, i) => ({
    id: `pdc-${i + 1}`,
    cells: [
      a.text,
      what[a.kind],
      a.toOn && a.toOn !== a.fromOn
        ? `dal ${itDate(a.fromOn)} al ${itDate(a.toOn)}`
        : itDate(a.fromOn),
    ],
  }));
  const entries = input
    .map((a, i) => {
      const refId = `pdc-${i + 1}`;
      if (a.kind === 'medication')
        return el(
          'entry',
          {},
          el(
            'substanceAdministration',
            { classCode: 'SBADM', moodCode: 'RQO' },
            tid(TPL.carePlanMedication) +
              // Il caso vuole anche l'estensione (CT23): lo spazio del piano di cura e la voce.
              el('id', { root: derivedUuid('piano-di-cura'), extension: a.id }) +
              el('text', {}, ref(refId)) +
              el(
                'effectiveTime',
                { 'xsi:type': 'IVL_TS' },
                el('low', { value: hl7Date(a.fromOn) }) +
                  (a.toOn ? el('high', { value: hl7Date(a.toOn) }) : ''),
              ) +
              el(
                'consumable',
                {},
                el(
                  'manufacturedProduct',
                  { classCode: 'MANU' },
                  tid(TPL.medicationProduct) +
                    el(
                      'manufacturedMaterial',
                      {},
                      tid(TPL.medicationMaterial) +
                        el(
                          'code',
                          {
                            code: a.drug.aic,
                            codeSystem: OID.aic,
                            codeSystemName: 'AIC',
                            displayName: a.drug.name,
                          },
                          el('originalText', {}, ref(refId)) +
                            (a.drug.atc
                              ? el('translation', {
                                  code: a.drug.atc,
                                  codeSystem: OID.atc,
                                  codeSystemName: 'WHO ATC',
                                })
                              : ''),
                        ),
                    ),
                ),
              ),
          ),
        );
      // L'esame da fare (D310): osservazione richiesta, con il codice LOINC (b213–b216).
      if (a.kind === 'exam')
        return el(
          'entry',
          {},
          el(
            'observation',
            { classCode: 'OBS', moodCode: 'RQO' },
            tid(TPL.carePlanObservation) +
              entryId(a.id) +
              el(
                'code',
                {
                  code: a.loinc.code,
                  codeSystem: OID.loinc,
                  codeSystemName: 'LOINC',
                  displayName: a.loinc.display,
                },
                el('originalText', {}, ref(refId)),
              ) +
              el('text', {}, ref(refId)) +
              el('statusCode', { code: 'active' }) +
              period(a.fromOn, a.toOn),
          ),
        );
      if (a.kind === 'encounter')
        return el(
          'entry',
          {},
          el(
            'encounter',
            { classCode: 'ENC', moodCode: 'RQO' },
            tid(TPL.carePlanEncounter) +
              entryId(a.id) +
              encounterCode(a.type, 'actCode') +
              el('text', {}, ref(refId)) +
              period(a.fromOn, a.toOn),
          ),
        );
      return el(
        'entry',
        {},
        el(
          'procedure',
          { classCode: 'PROC', moodCode: 'RQO' },
          tid(TPL.carePlanProcedure) +
            entryId(a.id) +
            procedureCode(a.code, refId) +
            el('text', {}, ref(refId)) +
            period(a.fromOn, a.toOn),
        ),
      );
    })
    .join('');
  return section(
    'PIANI_CURA',
    TPL.carePlan,
    '18776-5',
    'Piani di cura',
    'Piani di cura',
    table(['Attività', 'Che cosa', 'Quando'], rows),
    entries,
  );
}

/**
 * La visita o il ricovero come voce (EVN): nella sezione e dentro l'intervento (b247–b259). Dentro
 * l'intervento ha un identificativo suo, ricavato, perché ogni id del documento è unico (come
 * nell'esempio del Ministero). La struttura, se c'è, è chi l'ha eseguita (W002).
 */
const encounterEntry = (e: CdaEncounter, refId: string, within?: string) =>
  el(
    'encounter',
    { classCode: 'ENC', moodCode: 'EVN' },
    tid(TPL.encounter) +
      (within ? el('id', { root: derivedUuid(`${within}/${e.id}`) }) : entryId(e.id)) +
      encounterCode(e.type, 'pssit') +
      el('text', {}, ref(refId)) +
      period(e.fromOn, e.toOn) +
      (e.facility
        ? el(
            'performer',
            { typeCode: 'PRF' },
            el(
              'assignedEntity',
              {},
              el('id', { nullFlavor: 'UNK' }) +
                el(
                  'representedOrganization',
                  { classCode: 'ORG' },
                  el('name', {}, xmlText(e.facility)),
                ),
            ),
          )
        : ''),
  );

const encounterLabel = (e: CdaEncounter) => [e.type.display, e.facility].filter(Boolean).join(', ');

function proceduresSection(input: CdaProcedure[]): string {
  if (!input.length) return '';
  const rows = input.map((p, i) => ({
    id: `trt-${i + 1}`,
    cells: [
      p.text,
      p.code ? `${p.code.display} (ICD-9-CM ${p.code.code})` : '',
      p.toOn && p.toOn !== p.fromOn
        ? `dal ${itDate(p.fromOn)} al ${itDate(p.toOn)}`
        : itDate(p.fromOn),
      p.reason ? [p.reason.display, `(${p.reason.code})`].filter(Boolean).join(' ') : '',
      p.encounter ? encounterLabel(p.encounter) : '',
    ],
  }));
  const encounters = input
    .map((p, i) =>
      p.encounter
        ? el(
            'paragraph',
            {},
            el('content', { ID: `trt-r-${i + 1}` }, xmlText(encounterLabel(p.encounter))),
          )
        : '',
    )
    .join('');
  const entries = input
    .map((p, i) => {
      const refId = `trt-${i + 1}`;
      // L'intervento ha inizio e fine (b244): finché è in corso la fine non è nota.
      const time = el(
        'effectiveTime',
        {},
        el('low', { value: hl7Date(p.fromOn) }) +
          (p.status === 'active'
            ? el('high', { nullFlavor: 'UNK' })
            : el('high', { value: hl7Date(p.toOn ?? p.fromOn) })),
      );
      return el(
        'entry',
        {},
        el(
          'procedure',
          { classCode: 'PROC', moodCode: 'EVN' },
          tid(TPL.procedure) +
            entryId(p.id) +
            procedureCode(p.code, refId) +
            el('text', {}, ref(refId)) +
            el('statusCode', { code: p.status }) +
            time +
            (p.reason
              ? el(
                  'entryRelationship',
                  { typeCode: 'RSON' },
                  el(
                    'observation',
                    { classCode: 'OBS', moodCode: 'EVN' },
                    observationId(p.id) +
                      el('code', {
                        code: p.reason.code,
                        codeSystem: OID.icd9,
                        codeSystemName: 'ICD-9-CM',
                        displayName: p.reason.display,
                      }),
                  ),
                )
              : '') +
            (p.encounter
              ? el(
                  'entryRelationship',
                  { typeCode: 'RSON' },
                  encounterEntry(p.encounter, `trt-r-${i + 1}`, p.id),
                )
              : ''),
        ),
      );
    })
    .join('');
  return section(
    'TRATTAMENTI_PROCEDURE_TERAPEUTICHE_CHIRURGICHE_DIAGNOSTICHE',
    TPL.procedures,
    '47519-4',
    'Storie di Procedure',
    'Trattamenti e procedure terapeutiche, chirurgiche e diagnostiche',
    table(['Intervento o procedura', 'Codice', 'Quando', 'Diagnosi', 'Visita o ricovero'], rows) +
      encounters,
    entries,
  );
}

function encountersSection(input: CdaEncounter[]): string {
  if (!input.length) return '';
  const rows = input.map((e, i) => ({
    id: `vis-${i + 1}`,
    cells: [
      e.type.display,
      e.facility ?? '',
      e.toOn && e.toOn !== e.fromOn
        ? `dal ${itDate(e.fromOn)} al ${itDate(e.toOn)}`
        : itDate(e.fromOn),
      cellWithId(`vis-${i + 1}-mot`, e.reason),
    ],
  }));
  // La descrizione della visita o del ricovero (guida HL7 Italia, encounter/text): il motivo,
  // se scritto; il tipo ha il suo codice (D322).
  const entries = input
    .map((e, i) =>
      el('entry', {}, encounterEntry(e, e.reason ? `vis-${i + 1}-mot` : `vis-${i + 1}`)),
    )
    .join('');
  return section(
    'VISITE_RICOVERI',
    TPL.encounters,
    '46240-8',
    'Storia di ospedalizzazioni e storia di visite ambulatoriali',
    'Visite e Ricoveri',
    table(['Visita o ricovero', 'Struttura', 'Quando', 'Motivo'], rows),
    entries,
  );
}

/** La dichiarazione sulla donazione degli organi: la sezione è solo testo (Ministero, CT23). */
function organDonationSection(input: CdaOrganDonation | null | undefined): string {
  if (!input) return '';
  return section(
    'ASSENSO_DISSENSO_DONAZIONE_ORGANI',
    TPL.organDonation,
    '42348-3',
    'Dichiarazioni anticipate di trattamento',
    'Assenso/Dissenso Donazione Organi',
    table(
      ['Richiesta', 'Scelta del paziente', 'Data', 'Dove'],
      [
        {
          id: 'don-1',
          cells: [
            'Donazione organi',
            input.choice === 'consent' ? 'Assenso' : 'Dissenso',
            itDate(input.declaredOn),
            input.where ?? '',
          ],
        },
      ],
    ),
    '',
  );
}

function diseaseNetworksSection(input: CdaDiseaseNetwork[]): string {
  if (!input.length) return '';
  const label = (n: CdaDiseaseNetwork) =>
    'text' in n.network ? n.network.text : n.network.display;
  const state = {
    active: 'in corso',
    completed: 'conclusa',
    aborted: 'interrotta',
    suspended: 'sospesa',
  };
  const rows = input.map((n, i) => ({
    id: `ret-${i + 1}`,
    cells: [
      label(n),
      n.fromOn ? itDate(n.fromOn) : 'non nota',
      n.toOn ? itDate(n.toOn) : '',
      state[n.status],
      n.comment ?? '',
    ],
  }));
  const comments = input
    .map((n, i) =>
      n.comment
        ? el('paragraph', {}, el('content', { ID: `ret-n-${i + 1}` }, xmlText(n.comment)))
        : '',
    )
    .join('');
  const entries = input
    .map((n, i) => {
      const refId = `ret-${i + 1}`;
      const closed = n.status === 'completed' || n.status === 'aborted';
      return el(
        'entry',
        {},
        el(
          'act',
          { classCode: 'PCPR', moodCode: 'EVN' },
          tid(TPL.diseaseNetwork) +
            entryId(n.id) +
            ('text' in n.network
              ? el('code', { nullFlavor: 'OTH' }, el('originalText', {}, ref(refId)))
              : el('code', {
                  code: n.network.code,
                  codeSystem: n.network.system,
                  displayName: n.network.display,
                })) +
            // Con il codice, l'atto della guida HL7 Italia non ha il testo (D351); senza, il testo
            // resta il solo legame con la tabella.
            ('text' in n.network ? el('text', {}, ref(refId)) : '') +
            el('statusCode', { code: n.status }) +
            // La fine c'è solo se l'appartenenza è conclusa o interrotta (b305).
            el(
              'effectiveTime',
              {},
              (n.fromOn
                ? el('low', { value: hl7Date(n.fromOn) })
                : el('low', { nullFlavor: 'UNK' })) +
                (closed
                  ? n.toOn
                    ? el('high', { value: hl7Date(n.toOn) })
                    : el('high', { nullFlavor: 'UNK' })
                  : ''),
            ) +
            (n.comment ? commentAct(`ret-n-${i + 1}`) : ''),
        ),
      );
    })
    .join('');
  return el(
    'component',
    {},
    el(
      'section',
      { ID: 'RETI_PATOLOGIA' },
      tid(TPL.diseaseNetworks) +
        el('code', {
          code: 'PSSIT99',
          codeSystem: OID.pssIt,
          codeSystemName: 'ProfiloSanitarioSinteticoIT',
          displayName: 'Reti di Patologia',
        }) +
        el('title', {}, xmlText('Reti di Patologia')) +
        el(
          'text',
          {},
          table(['Rete di patologia', 'Dal', 'Al', 'Stato', 'Note'], rows) + comments,
        ) +
        entries,
    ),
  );
}

export function buildPssCda(input: PssCdaInput): string {
  const { document: d, patient: p, author: a } = input;
  const docKey = `${d.id.root}^${d.id.extension}`;
  const patientAddress = completeAddress(p.address);
  const header =
    el('realmCode', { code: 'IT' }) +
    el('typeId', { root: '2.16.840.1.113883.1.3', extension: 'POCD_MT000040UV02' }) +
    el('templateId', {
      root: TPL.document,
      extension: PSS_TEMPLATE_VERSION,
      assigningAuthorityName: 'HL7 Italia',
    }) +
    el('id', {
      root: d.id.root,
      extension: d.id.extension,
      assigningAuthorityName: d.idAuthority || null,
    }) +
    el('code', {
      code: PSS_LOINC,
      codeSystem: OID.loinc,
      codeSystemName: 'LOINC',
      displayName: 'Profilo Sanitario Sintetico',
    }) +
    el('title', {}, 'Profilo Sanitario Sintetico') +
    el('effectiveTime', { value: hl7Time(d.createdAt) }) +
    el('confidentialityCode', {
      code: d.confidentiality,
      codeSystem: OID.confidentiality,
      codeSystemName: 'HL7 Confidentiality',
    }) +
    el('languageCode', { code: 'it-IT' }) +
    el('setId', { root: d.setId.root, extension: d.setId.extension }) +
    el('versionNumber', { value: d.version }) +
    el(
      'recordTarget',
      {},
      el(
        'patientRole',
        {},
        cfId(p.fiscalCode) +
          (patientAddress ? addr(patientAddress, 'H') : '') +
          el(
            'patient',
            {},
            name(p) +
              el('administrativeGenderCode', {
                code: p.sex,
                codeSystem: OID.gender,
                codeSystemName: 'HL7 AdministrativeGender',
                displayName: p.sex === 'M' ? 'Maschio' : 'Femmina',
              }) +
              el('birthTime', { value: hl7Date(p.birthDate) }) +
              (p.birthPlace
                ? el(
                    'birthplace',
                    {},
                    el(
                      'place',
                      {},
                      el(
                        'addr',
                        {},
                        el('country', {}, '100') +
                          (p.birthPlace.province
                            ? el('county', {}, xmlText(p.birthPlace.province))
                            : '') +
                          el('city', {}, xmlText(p.birthPlace.city)) +
                          el('censusTract', {}, xmlText(p.birthPlace.istatCode)),
                      ),
                    ),
                  )
                : ''),
          ),
      ),
    ) +
    el(
      'author',
      {},
      el('time', { value: hl7Time(a.time) }) +
        el(
          'assignedAuthor',
          {},
          cfId(a.fiscalCode) +
            el('code', {
              code: 'MMG',
              codeSystem: OID.authorCode,
              codeSystemName: 'assignedAuthorCode_PSSIT',
              displayName: 'Medico di Medicina Generale',
            }) +
            telecoms(a.telecoms) +
            el('assignedPerson', {}, name(a, a.prefix)),
        ),
    ) +
    el(
      'custodian',
      {},
      el(
        'assignedCustodian',
        {},
        el(
          'representedCustodianOrganization',
          {},
          el('id', { root: input.custodian.id.root, extension: input.custodian.id.extension }) +
            el('name', {}, xmlText(input.custodian.name)) +
            // L'uso dell'indirizzo lo vuole la guida v1.5 (D281); il Ministero non lo vincola.
            addr(input.custodian.address, 'WP'),
        ),
      ),
    ) +
    el(
      'legalAuthenticator',
      {},
      el('time', { value: hl7Time(input.legalAuthenticatorTime) }) +
        el('signatureCode', { code: 'S' }) +
        el(
          'assignedEntity',
          {},
          cfId(a.fiscalCode) + oneTelecom(a.telecoms) + el('assignedPerson', {}, name(a, a.prefix)),
        ),
    ) +
    el(
      'documentationOf',
      {},
      el('serviceEvent', {}, el('effectiveTime', { value: hl7Time(input.serviceTime) })),
    ) +
    (d.replaces
      ? el(
          'relatedDocument',
          { typeCode: 'RPLC' },
          el(
            'parentDocument',
            {},
            el('id', { root: d.replaces.root, extension: d.replaces.extension }),
          ),
        )
      : '');
  const body =
    allergiesSection(input.allergies, docKey) +
    therapiesSection(input.therapies, docKey) +
    problemsSection(input.problems, docKey) +
    familySection(input.familyHistory, docKey) +
    vitalsSection(input.vitals) +
    lifestyleSection(input.lifestyle) +
    functionalSection(input.motorCapacity) +
    vaccinationsSection(input.vaccinations ?? []) +
    pregnanciesSection(input.pregnancies ?? []) +
    labResultsSection(input.labResults ?? []) +
    exemptionsSection(input.exemptions ?? []) +
    devicesSection(input.devices ?? []) +
    carePlanSection(input.carePlan ?? []) +
    proceduresSection(input.procedures ?? []) +
    encountersSection(input.encounters ?? []) +
    organDonationSection(input.organDonation) +
    diseaseNetworksSection(input.diseaseNetworks ?? []);
  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    `<ClinicalDocument xmlns="urn:hl7-org:v3" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
    header +
    el('component', {}, el('structuredBody', {}, body)) +
    '</ClinicalDocument>'
  );
}
