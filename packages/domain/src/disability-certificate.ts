import { checkFiscalCode } from './codice-fiscale';
import { hasInvalidXmlCharacter, type IssueSink, type WorkInjuryIssue } from './work-injury';

/**
 * Certificato medico introduttivo per l'accertamento della disabilità (D427). Con la riforma della
 * disabilità (D.Lgs. 3 maggio 2024, n. 62, art. 8) il certificato avvia il procedimento della
 * valutazione di base all'INPS: il medico lo trasmette per via telematica con il servizio online
 * dell'INPS, e il certificato contiene i dati anagrafici, il codice fiscale e il numero della
 * tessera sanitaria, la documentazione dell'accertamento diagnostico con l'anamnesi e la
 * catamnesi, la diagnosi codificata con l'ICD, il decorso e la prognosi (c. 3), con l'eventuale
 * elezione di domicilio presso un patronato o un'associazione (c. 4). Dal 1° gennaio 2027 vale in
 * tutto il territorio; prima, solo nelle province della sperimentazione, e il servizio dell'INPS
 * sceglie da sé il certificato giusto dalla residenza o dal domicilio del paziente.
 *
 * Il programma prepara la scheda con i dati nell'ordine dei passaggi del servizio (tutorial
 * dell'INPS per i medici certificatori del 25/05/2026), la controlla e registra il numero che
 * l'INPS dà all'invio. L'invio resta del medico, nel servizio dell'INPS: il programma non prepara
 * il file XML del servizio (D435). Sono controlli di forma: la diagnosi, i codici e le
 * attestazioni li sceglie il medico (regola 3).
 *
 * Fino al 31/12/2027, per chi ha almeno 70 anni con le due condizioni della legge 50/2026, il
 * servizio porta al certificato di prima della riforma (messaggio INPS n. 1377/2026). Il programma
 * lo prepara nello stesso certificato, con `procedure` «pre_reform»: i contenuti della circolare
 * INPS n. 42 del 17/2/2025, par. 1.1, con le parole del fac-simile dell'INPS (D436).
 */

/** «… e altresì l'eventuale accertamento relativo a:» (passaggio 3). */
export const DISABILITY_ASSESSMENTS = [
  'cecita',
  'sordita',
  'sordocecita',
  'collocamento_mirato',
  'inclusione_scolastica',
] as const;
export type DisabilityAssessment = (typeof DISABILITY_ASSESSMENTS)[number];
export const DISABILITY_ASSESSMENT_LABELS: Record<DisabilityAssessment, string> = {
  cecita: 'Cecità (legge 382/1970 e legge 138/2001)',
  sordita: 'Sordità (legge 381/1970, sordità preverbale)',
  sordocecita: 'Sordocecità (legge 107/2010)',
  collocamento_mirato:
    'Collocamento mirato (legge 68/1999 e art. 1, c. 1, lett. c, del D.Lgs. 151/2015)',
  inclusione_scolastica:
    'Inclusione scolastica (legge 13 luglio 2015, n. 107, art. 1, c. 181, lett. c, n. 5)',
};

/** «Il medico certifica che:» (passaggio 3): nessuna, una o più. */
export const DISABILITY_DECLARATIONS = [
  'neoplasia',
  'intrasportabilita',
  'gravita',
  'anffas',
  'fatto_di_terzi',
] as const;
export type DisabilityDeclaration = (typeof DISABILITY_DECLARATIONS)[number];
export const DISABILITY_DECLARATION_LABELS: Record<DisabilityDeclaration, string> = {
  neoplasia: 'La persona è affetta da malattia neoplastica in atto (legge 80/2006).',
  intrasportabilita:
    'Sussistono in atto controindicazioni mediche che rendono pericoloso per sé o per gli altri lo spostamento della persona dal suo domicilio (intrasportabilità).',
  gravita:
    'La persona è affetta da patologia in situazione di gravità ai sensi del DM 2 agosto 2007 e dell’art. 25, c. 6, del DL 90/2014, convertito dalla legge 114/2014.',
  anffas: 'La persona è affetta da patologia di competenza ANFFAS.',
  fatto_di_terzi:
    'Per gli effetti dell’art. 41 della legge 183/2010, una o più infermità per le quali si chiede il riconoscimento dello stato invalidante potrebbero dipendere da fatto illecito di terzi.',
};

/** Il certificato: quello della riforma (D.Lgs. 62/2024) o quello di prima (D436). */
export const DISABILITY_PROCEDURES = ['reform', 'pre_reform'] as const;
export type DisabilityProcedure = (typeof DISABILITY_PROCEDURES)[number];

/**
 * L'ultimo giorno del certificato di prima per chi ha almeno 70 anni con le due condizioni
 * (messaggio INPS n. 1377/2026: «non oltre la data del 31 dicembre 2027»).
 */
export const PRE_REFORM_LAST_DAY = '2027-12-31';

/** «Il presente certificato è rilasciato ai fini della domanda di:» (certificato di prima). */
export const PRE_REFORM_PURPOSES = [
  'invalidita',
  'cecita',
  'sordita',
  'sordocecita',
  'handicap',
  'disabilita',
] as const;
export type PreReformPurpose = (typeof PRE_REFORM_PURPOSES)[number];
export const PRE_REFORM_PURPOSE_LABELS: Record<PreReformPurpose, string> = {
  invalidita: 'Invalidità civile',
  cecita: 'Cecità',
  sordita: 'Sordità',
  sordocecita: 'Sordocecità (legge 24 giugno 2010, n. 107)',
  handicap: 'Handicap',
  disabilita: 'Disabilità',
};

/** La deambulazione e gli atti quotidiani: sì, no, «non mi esprimo». */
export const PRE_REFORM_ANSWERS = ['si', 'no', 'non_mi_esprimo'] as const;
export type PreReformAnswer = (typeof PRE_REFORM_ANSWERS)[number];
export const PRE_REFORM_ANSWER_LABELS: Record<PreReformAnswer, string> = {
  si: 'Sì',
  no: 'No',
  non_mi_esprimo: 'Non mi esprimo',
};

/** Le attestazioni del certificato di prima, con le parole del fac-simile dell'INPS. */
export const PRE_REFORM_DECLARATIONS = [
  'neoplasia',
  'gravita',
  'intrasportabilita',
  'fatto_di_terzi',
] as const satisfies readonly DisabilityDeclaration[];
export type PreReformDeclaration = (typeof PRE_REFORM_DECLARATIONS)[number];
export const PRE_REFORM_DECLARATION_LABELS: Record<PreReformDeclaration, string> = {
  neoplasia: 'Affetta da malattia neoplastica in atto',
  gravita: 'Affetta da patologia in situazione di gravità ai sensi del D.M. 2 agosto 2007',
  intrasportabilita:
    'Sussistono in atto controindicazioni mediche che rendono rischioso o pericoloso per sé o per gli altri lo spostamento del soggetto dal suo domicilio',
  fatto_di_terzi:
    'Per gli effetti di cui all’art. 41 della legge n. 183/2010, una o più infermità, per le quali si chiede il riconoscimento dello stato invalidante, potrebbero dipendere da fatto illecito di terzi',
};

/** «In qualità di» del rappresentante legale (passaggio 2). */
export const DISABILITY_REPRESENTATIVE_ROLES = [
  'genitore_dichiarante',
  'genitore_unico',
  'genitore_affidatario',
  'tutore',
  'curatore',
  'amministratore_di_sostegno',
] as const;
export type DisabilityRepresentativeRole = (typeof DISABILITY_REPRESENTATIVE_ROLES)[number];
export const DISABILITY_REPRESENTATIVE_ROLE_LABELS: Record<DisabilityRepresentativeRole, string> = {
  genitore_dichiarante: 'Genitore dichiarante',
  genitore_unico: 'Genitore unico',
  genitore_affidatario: 'Genitore affidatario',
  tutore: 'Tutore',
  curatore: 'Curatore',
  amministratore_di_sostegno: 'Amministratore di sostegno',
};

/** Elezione di domicilio (art. 8, c. 4): presso un patronato o un'associazione di categoria. */
export const DISABILITY_DOMICILE_KINDS = ['nessuna', 'patronato', 'associazione'] as const;
export type DisabilityDomicileKind = (typeof DISABILITY_DOMICILE_KINDS)[number];
export const DISABILITY_DOMICILE_KIND_LABELS: Record<DisabilityDomicileKind, string> = {
  nessuna: 'Nessuna',
  patronato: 'Presso un patronato',
  associazione: 'Presso un’associazione di categoria',
};
/** Le associazioni del servizio dell'INPS (art. 4, c. 4, della legge 104/1992). */
export const DISABILITY_ASSOCIATIONS = ['ANMIC', 'UICI', 'ENS', 'ANFFAS'] as const;
export type DisabilityAssociation = (typeof DISABILITY_ASSOCIATIONS)[number];

/** Anamnesi e catamnesi, decorso e prognosi, diagnosi: al più 1000 caratteri ciascuno. */
export const DISABILITY_TEXT_MAX = 1000;
/** Da uno a cinque codici ICD-9-CM. */
export const DISABILITY_ICD9_MAX = 5;
/**
 * Ogni allegato al più «2 mega» (FAQ dell'INPS sulla riforma, n. 6): oltre i 2 MiB è un
 * problema; fra due milioni di byte e 2 MiB un avviso, perché la FAQ non dice quale dei due.
 */
export const DISABILITY_FILE_MAX = 2 * 1024 * 1024;
export const DISABILITY_FILE_WARN = 2_000_000;
/** Dai 70 anni, nelle province della riforma, le due condizioni della legge 50/2026. */
export const DISABILITY_ELDERLY_AGE = 70;
/** Con le due condizioni, la domanda amministrativa entro 90 giorni dal certificato. */
export const DISABILITY_OLD_PROCEDURE_DAYS = 90;
/** Un codice ICD-9-CM: categoria, sottocategoria o codice, anche V ed E. */
export const DISABILITY_ICD9_PATTERN = /^(?:\d{3}|V\d{2}|E\d{3})(?:\.\d{1,2})?$/;

export interface DisabilityAddress {
  street: string | null;
  number: string | null;
  town: string | null;
  /** La sigla della provincia. */
  province: string | null;
  postalCode: string | null;
}

export interface DisabilityIdentityDocument {
  /** Come lo chiama il menu del servizio (per esempio carta d'identità). */
  kind: string | null;
  number: string | null;
  issuedBy: string | null;
  issuedOn: string | null;
  expiresOn: string | null;
}

export interface DisabilityPatient {
  lastName: string | null;
  firstName: string | null;
  fiscalCode: string | null;
  birthDate: string | null;
  /** Il comune di nascita, o lo Stato estero. */
  birthPlace: string | null;
  /** Per i minori, il cellulare e l'email del rappresentante legale (FAQ n. 5). */
  mobile: string | null;
  email: string | null;
  pec: string | null;
  /** Il numero di identificazione della tessera sanitaria. */
  healthCardNumber: string | null;
  document: DisabilityIdentityDocument;
  residence: DisabilityAddress;
  /** Solo se diverso dalla residenza; la struttura residenziale, se il paziente vive in una. */
  domicile: (DisabilityAddress & { facility: string | null }) | null;
}

export interface DisabilityRepresentative {
  role: DisabilityRepresentativeRole | null;
  lastName: string | null;
  firstName: string | null;
  fiscalCode: string | null;
  birthDate: string | null;
  birthPlace: string | null;
}

export interface DisabilityIcd9 {
  code: string;
  description: string | null;
}

/** Un documento sanitario fra gli allegati del paziente (passaggio 5). */
export interface DisabilityDocument {
  attachmentId: string;
  name: string;
  size: number;
  mimeType: string | null;
}

/** I campi del certificato di prima che quello della riforma non ha (D436). */
export interface DisabilityPreReform {
  sex: 'M' | 'F' | null;
  /** L'ASL di appartenenza. */
  asl: string | null;
  /** «Obiettività». */
  objectivity: string | null;
  /** «Ulteriore specificazione della patologia». */
  furtherSpecification: string | null;
  /** «Terapia». */
  therapy: string | null;
  purposes: PreReformPurpose[];
  /** «Impossibilitata a deambulare senza l'aiuto permanente di un accompagnatore». */
  walking: PreReformAnswer | null;
  /** «Non in grado di compiere gli atti quotidiani della vita senza assistenza continua». */
  dailyLife: PreReformAnswer | null;
  /** «Affetta da patologia di competenza ANFFAS»: sì o no. */
  anffas: boolean | null;
  /** «Sono presenti patologie di disabilità intellettiva e/o relazionale»: il codice ICD-9-CM. */
  intellectualDisability: DisabilityIcd9 | null;
  /** «Specialista in commissione»: il servizio lo chiede solo per i residenti di una regione. */
  commissionSpecialist: string | null;
}

export const emptyPreReform = (): DisabilityPreReform => ({
  sex: null,
  asl: null,
  objectivity: null,
  furtherSpecification: null,
  therapy: null,
  purposes: [],
  walking: null,
  dailyLife: null,
  anffas: null,
  intellectualDisability: null,
  commissionSpecialist: null,
});

export interface DisabilityCertificateInput {
  /** Il certificato della riforma o quello di prima (D436). */
  procedure: DisabilityProcedure;
  patient: DisabilityPatient;
  /** Per il minore, l'interdetto, l'inabilitato, chi ha l'amministratore di sostegno. */
  representative: DisabilityRepresentative | null;
  /**
   * Dai 70 anni (legge 50/2026): a) almeno una patologia cronica; b) condizioni cliniche con la
   * progressiva riduzione delle funzioni fisiologiche e il rischio di perdita dell'autonomia
   * (art. 27, c. 2, del D.Lgs. 29/2024). Con tutte e due, la procedura previgente.
   */
  elderly: { chronicDisease: boolean | null; functionalDecline: boolean | null };
  /** Il paziente è stato informato che il certificato avvia il procedimento (passaggio 3). */
  informed: boolean;
  assessments: DisabilityAssessment[];
  /** «Il Cittadino dichiara di essere già invalido per cause di»: la voce del menu dell'INPS. */
  alreadyDisabledFor: string | null;
  history: string | null;
  course: string | null;
  diagnosis: string | null;
  icd9: DisabilityIcd9[];
  declarations: DisabilityDeclaration[];
  /** Valutazione agli atti, senza la visita diretta (art. 12, c. 2, lett. m, del D.Lgs. 62/2024). */
  recordsOnly: boolean;
  /** Il paziente aderisce ai servizi proattivi dell'INPS. */
  proactiveServices: boolean;
  domicileElection: {
    kind: DisabilityDomicileKind;
    association: DisabilityAssociation | null;
    /** La denominazione del patronato o dell'associazione. */
    name: string | null;
    /** L'indirizzo dell'ufficio, come lo mostra il servizio. */
    address: string | null;
  };
  documents: DisabilityDocument[];
  /** Solo per il certificato di prima. */
  preReform: DisabilityPreReform;
  doctor: {
    lastName: string | null;
    firstName: string | null;
    /** Il numero di iscrizione all'ordine provinciale, solo le cifre significative (FAQ n. 9). */
    orderNumber: string | null;
    place: string | null;
    date: string | null;
  };
}

const blank = (s: string | null | undefined) => !s || !s.trim();
const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const MIN_DATE = '1900-01-01';

/** Il giorno esiste: Date.parse accetta il 30 febbraio e lo sposta al 2 marzo. */
function realDay(value: string): boolean {
  const ms = Date.parse(`${value}T12:00:00Z`);
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}

/** Una data valida, non prima del 1900: altrimenti il problema e false. */
function checkDay(
  value: string | null | undefined,
  field: string,
  label: string,
  add: IssueSink,
  required: boolean,
): boolean {
  const name = capitalized(label.replace(/^(la|il|lo) /, ''));
  if (blank(value)) {
    if (required) add(field, `Manca ${label}`);
    return false;
  }
  if (!isoDate.test(value!) || !realDay(value!)) {
    add(field, `${name}: non valida`);
    return false;
  }
  if (value! < MIN_DATE) {
    add(field, `${name}: non prima del 01/01/1900`);
    return false;
  }
  return true;
}

const capitalized = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Gli anni compiuti al giorno dato. */
export function ageOn(birthDate: string, day: string): number {
  const [by, bm, bd] = birthDate.split('-').map(Number) as [number, number, number];
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}

/** Il giorno del certificato: la data scritta dal medico, se valida; altrimenti oggi. */
export function certificateDay(c: Pick<DisabilityCertificateInput, 'doctor'>, today: string) {
  const d = c.doctor.date;
  return d && isoDate.test(d) && realDay(d) ? d : today;
}

/** Gli anni del paziente al giorno del certificato, se la data di nascita è valida. */
export function patientAge(
  c: Pick<DisabilityCertificateInput, 'doctor' | 'patient'>,
  today: string,
): number | null {
  const b = c.patient.birthDate;
  if (!b || !isoDate.test(b) || !realDay(b)) return null;
  return ageOn(b, certificateDay(c, today));
}

/** Il paziente ha almeno 70 anni al giorno del certificato. */
export function isElderly(c: DisabilityCertificateInput, today: string): boolean {
  const age = patientAge(c, today);
  return age !== null && age >= DISABILITY_ELDERLY_AGE;
}

/** Il paziente è minorenne al giorno del certificato. */
export function isMinor(c: Pick<DisabilityCertificateInput, 'doctor' | 'patient'>, today: string) {
  const age = patientAge(c, today);
  return age !== null && age < 18;
}

/**
 * La procedura previgente (legge 50/2026): il paziente ha almeno 70 anni e il medico segnala
 * tutte e due le condizioni, con il certificato non dopo il 31/12/2027. Il servizio dell'INPS
 * porta allora al certificato di prima, che il paziente abbina alla domanda amministrativa entro
 * 90 giorni, con la visita all'ASL.
 */
export function oldProcedure(c: DisabilityCertificateInput, today: string): boolean {
  return (
    isElderly(c, today) &&
    c.elderly.chronicDisease === true &&
    c.elderly.functionalDecline === true &&
    certificateDay(c, today) <= PRE_REFORM_LAST_DAY
  );
}

/** Il giorno entro cui presentare la domanda amministrativa: 90 giorni dopo l'invio. */
export function oldProcedureDeadline(sentDay: string): string {
  const ms = Date.parse(`${sentDay}T12:00:00Z`) + DISABILITY_OLD_PROCEDURE_DAYS * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

function checkText(
  value: string | null | undefined,
  field: string,
  label: string,
  add: IssueSink,
  max: number | null,
) {
  if (!value) return;
  if (max !== null && value.trim().length > max) add(field, `${label}: al più ${max} caratteri`);
  if (hasInvalidXmlCharacter(value)) add(field, `${label}: contiene un carattere non ammesso`);
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PROVINCE = /^[A-Za-z]{2}$/;
const POSTAL_CODE = /^\d{5}$/;

function checkAddress(a: DisabilityAddress, prefix: string, label: string, add: IssueSink): void {
  if (blank(a.street)) add(`${prefix}.indirizzo`, `${label}: manca l’indirizzo`);
  if (blank(a.number)) add(`${prefix}.civico`, `${label}: manca il numero civico`);
  if (blank(a.town)) add(`${prefix}.comune`, `${label}: manca il comune`);
  if (blank(a.province)) add(`${prefix}.provincia`, `${label}: manca la provincia`);
  else if (!PROVINCE.test(a.province!.trim()))
    add(`${prefix}.provincia`, `${label}: la provincia con la sigla di due lettere`);
  if (blank(a.postalCode)) add(`${prefix}.cap`, `${label}: manca il CAP`);
  else if (!POSTAL_CODE.test(a.postalCode!.trim()))
    add(`${prefix}.cap`, `${label}: il CAP ha cinque cifre`);
}

/** Cognome, nome, codice fiscale e nascita del paziente: se la data di nascita è valida. */
function checkIdentity(p: DisabilityPatient, day: string, add: IssueSink): boolean {
  if (blank(p.lastName)) add('paziente.cognome', 'Paziente: manca il cognome');
  if (blank(p.firstName)) add('paziente.nome', 'Paziente: manca il nome');
  if (blank(p.fiscalCode)) add('paziente.codiceFiscale', 'Paziente: manca il codice fiscale');
  else if (!checkFiscalCode(p.fiscalCode!).valid)
    add('paziente.codiceFiscale', 'Paziente: codice fiscale non valido');
  const birthOk = checkDay(p.birthDate, 'paziente.nascita', 'la data di nascita', add, true);
  if (birthOk && p.birthDate! > day)
    add('paziente.nascita', 'Data di nascita: non dopo la data del certificato');
  if (blank(p.birthPlace)) add('paziente.luogoNascita', 'Paziente: manca il luogo di nascita');
  return birthOk && p.birthDate! <= day;
}

/** Un codice ICD-9-CM: la forma e, con il catalogo, che ci sia. */
function checkCode(
  code: string,
  field: string,
  known: ReadonlySet<string> | null | undefined,
  add: IssueSink,
) {
  const c = code.trim().toUpperCase();
  if (!DISABILITY_ICD9_PATTERN.test(c)) add(field, `Codice ICD-9-CM non valido: ${code}`);
  else if (known && !known.has(c))
    add(field, `Codice ICD-9-CM che non è nel catalogo in uso: ${c}`);
  return c;
}

/** Al più cinque codici, senza ripetizioni. */
function checkCodes(
  c: DisabilityCertificateInput,
  known: ReadonlySet<string> | null | undefined,
  add: IssueSink,
) {
  if (c.icd9.length > DISABILITY_ICD9_MAX)
    add('icd9', `Codici ICD-9-CM: al più ${DISABILITY_ICD9_MAX}`);
  const seen = new Set<string>();
  for (const x of c.icd9) {
    const code = checkCode(x.code, 'icd9', known, add);
    if (seen.has(code)) add('icd9', `Codice ICD-9-CM ripetuto: ${code}`);
    seen.add(code);
  }
}

/** Il medico: cognome, nome, numero di iscrizione all'ordine e luogo. */
function checkDoctor(d: DisabilityCertificateInput['doctor'], add: IssueSink) {
  if (blank(d.lastName)) add('medico.cognome', 'Medico: manca il cognome');
  if (blank(d.firstName)) add('medico.nome', 'Medico: manca il nome');
  if (blank(d.orderNumber))
    add('medico.iscrizione', 'Medico: manca il numero di iscrizione all’ordine');
  else if (!/^[1-9]\d*$/.test(d.orderNumber!.trim()))
    add(
      'medico.iscrizione',
      'Numero di iscrizione all’ordine: solo le cifre significative, senza zeri davanti',
    );
  if (blank(d.place)) add('medico.luogo', 'Manca il luogo del certificato');
}

/** Le due domande della legge 50/2026, senza risposta. */
function checkElderlyAnswers(c: DisabilityCertificateInput, add: IssueSink) {
  if (c.elderly.chronicDisease === null)
    add('anziano.cronica', 'Paziente di almeno 70 anni: dire se ha almeno una patologia cronica');
  if (c.elderly.functionalDecline === null)
    add(
      'anziano.autonomia',
      'Paziente di almeno 70 anni: dire se le condizioni cliniche comportano la progressiva riduzione delle funzioni, con il rischio di perdere l’autonomia',
    );
}

export interface DisabilityCheck {
  /** Da correggere: il servizio dell'INPS non lascia proseguire. */
  problems: WorkInjuryIssue[];
  /** Da guardare: il certificato si può mandare lo stesso. */
  warnings: WorkInjuryIssue[];
}

/**
 * I controlli di forma del certificato, con i campi obbligatori del servizio dell'INPS (gli
 * asterischi dei passaggi 1-5 del tutorial e le FAQ sulla riforma). `knownCodes`, se c'è il
 * catalogo ICD-9-CM in uso, dice quali codici scelti esistono.
 */
export function checkDisabilityCertificate(
  c: DisabilityCertificateInput,
  ctx: { today: string; knownCodes?: ReadonlySet<string> | null },
): DisabilityCheck {
  const problems: WorkInjuryIssue[] = [];
  const warnings: WorkInjuryIssue[] = [];
  const add: IssueSink = (field, message) => problems.push({ field, message });
  const warn: IssueSink = (field, message) => warnings.push({ field, message });
  const { today } = ctx;
  if (c.procedure === 'pre_reform') return checkPreReformCertificate(c, ctx);

  // Passaggio 4, in fondo: il giorno del certificato conta per l'età e per il documento.
  const d = c.doctor;
  const dayOk = checkDay(d.date, 'medico.data', 'la data del certificato', add, true);
  if (dayOk && d.date! > today) add('medico.data', 'Data del certificato: non dopo oggi');
  const day = certificateDay(c, today);

  // Passaggio 1: anagrafica.
  const p = c.patient;
  const birthOk = checkIdentity(p, day, add);
  const minor = birthOk && ageOn(p.birthDate!, day) < 18;
  const mobileOf = minor ? 'Cellulare del rappresentante legale' : 'Cellulare';
  if (blank(p.mobile)) add('paziente.cellulare', `Manca il ${mobileOf.toLowerCase()}`);
  else if (!/^\+?\d{6,15}$/.test(p.mobile!.replace(/[\s./-]/g, '')))
    add('paziente.cellulare', `${mobileOf}: solo cifre, con il + davanti per un numero estero`);
  if (!blank(p.email) && !EMAIL.test(p.email!.trim()))
    add('paziente.email', 'Email: indirizzo non valido');
  if (!blank(p.pec) && !EMAIL.test(p.pec!.trim())) add('paziente.pec', 'PEC: indirizzo non valido');
  if (blank(p.healthCardNumber))
    add('paziente.tessera', 'Manca il numero di identificazione della tessera sanitaria');
  else if (!/^\d{20}$/.test(p.healthCardNumber!.replace(/\s/g, '')))
    warn(
      'paziente.tessera',
      'Tessera sanitaria: il numero di identificazione ha di solito 20 cifre (sul retro della tessera)',
    );

  const doc = p.document;
  if (blank(doc.kind)) add('documento.tipo', 'Documento d’identità: manca il tipo');
  if (blank(doc.number)) add('documento.numero', 'Documento d’identità: manca il numero');
  if (blank(doc.issuedBy))
    add('documento.rilasciatoDa', 'Documento d’identità: manca chi l’ha rilasciato');
  const issuedOk = checkDay(
    doc.issuedOn,
    'documento.emissione',
    'la data di emissione del documento',
    add,
    true,
  );
  if (issuedOk && doc.issuedOn! > today)
    add('documento.emissione', 'Data di emissione del documento: non dopo oggi');
  if (issuedOk && birthOk && doc.issuedOn! < p.birthDate!)
    add('documento.emissione', 'Data di emissione del documento: non prima della nascita');
  const expiryOk = checkDay(
    doc.expiresOn,
    'documento.scadenza',
    'la data di scadenza del documento',
    add,
    true,
  );
  if (expiryOk && doc.expiresOn! < day)
    add('documento.scadenza', 'Documento d’identità scaduto: ne serve uno valido');
  if (issuedOk && expiryOk && doc.expiresOn! <= doc.issuedOn!)
    add('documento.scadenza', 'Data di scadenza del documento: dopo quella di emissione');

  checkAddress(p.residence, 'residenza', 'Residenza', add);
  if (p.domicile) {
    checkAddress(p.domicile, 'domicilio', 'Domicilio', add);
    checkText(p.domicile.facility, 'domicilio.struttura', 'Struttura residenziale', add, 200);
  }

  // Passaggio 2: il rappresentante legale.
  const r = c.representative;
  if (minor && !r)
    add('rappresentante', 'Paziente minorenne: servono i dati del rappresentante legale');
  if (r) {
    if (!r.role || !(DISABILITY_REPRESENTATIVE_ROLES as readonly string[]).includes(r.role))
      add('rappresentante.qualita', 'Rappresentante legale: manca in qualità di che cosa');
    if (blank(r.lastName)) add('rappresentante.cognome', 'Rappresentante legale: manca il cognome');
    if (blank(r.firstName)) add('rappresentante.nome', 'Rappresentante legale: manca il nome');
    if (!blank(r.fiscalCode) && !checkFiscalCode(r.fiscalCode!).valid)
      add('rappresentante.codiceFiscale', 'Rappresentante legale: codice fiscale non valido');
    if (
      checkDay(
        r.birthDate,
        'rappresentante.nascita',
        'la data di nascita del rappresentante legale',
        add,
        true,
      ) &&
      r.birthDate! > today
    )
      add('rappresentante.nascita', 'Data di nascita del rappresentante legale: non dopo oggi');
    if (blank(r.birthPlace))
      add('rappresentante.luogoNascita', 'Rappresentante legale: manca il luogo di nascita');
  }

  // Dai 70 anni: le due condizioni della legge 50/2026; con tutte e due, il certificato di prima.
  if (birthOk && ageOn(p.birthDate!, day) >= DISABILITY_ELDERLY_AGE) {
    checkElderlyAnswers(c, add);
    if (oldProcedure(c, today))
      add(
        'procedura',
        'Paziente di almeno 70 anni con le due condizioni: fino al 31/12/2027 vale il certificato di prima della riforma (messaggio INPS n. 1377/2026)',
      );
  }

  // Passaggio 3: diagnosi.
  if (!c.informed)
    add(
      'informato',
      'Informare il paziente che il certificato avvia il procedimento della valutazione di base della disabilità',
    );
  for (const a of c.assessments)
    if (!(DISABILITY_ASSESSMENTS as readonly string[]).includes(a))
      add('accertamenti', `Accertamento non previsto: ${a}`);
  checkText(c.alreadyDisabledFor, 'giaInvalido', 'Già invalido per cause di', add, 200);
  const texts = [
    ['history', 'anamnesi', 'l’anamnesi e la catamnesi', 'Anamnesi e catamnesi'],
    ['course', 'decorso', 'il decorso e la prognosi', 'Decorso e prognosi'],
    ['diagnosis', 'diagnosi', 'la diagnosi', 'Diagnosi'],
  ] as const;
  for (const [key, field, missing, name] of texts) {
    const v = c[key];
    if (blank(v)) add(field, `Manca ${missing}`);
    else checkText(v, field, name, add, DISABILITY_TEXT_MAX);
  }

  if (c.icd9.length === 0) add('icd9', 'Manca il codice ICD-9-CM della diagnosi: almeno uno');
  checkCodes(c, ctx.knownCodes, add);
  for (const x of c.declarations)
    if (!(DISABILITY_DECLARATIONS as readonly string[]).includes(x))
      add('certifica', `Attestazione non prevista: ${x}`);

  // Passaggio 4: attestazioni ed elezione di domicilio.
  const e = c.domicileElection;
  if (!(DISABILITY_DOMICILE_KINDS as readonly string[]).includes(e.kind))
    add('domicilioEletto', 'Elezione di domicilio: scegliere nessuna, patronato o associazione');
  else if (e.kind !== 'nessuna') {
    if (
      e.kind === 'associazione' &&
      (!e.association || !(DISABILITY_ASSOCIATIONS as readonly string[]).includes(e.association))
    )
      add(
        'domicilioEletto.associazione',
        'Elezione di domicilio: manca l’associazione (ANMIC, UICI, ENS o ANFFAS)',
      );
    if (blank(e.name))
      add(
        'domicilioEletto.denominazione',
        e.kind === 'patronato'
          ? 'Elezione di domicilio: manca il patronato'
          : 'Elezione di domicilio: manca la denominazione dell’associazione',
      );
    checkText(e.name, 'domicilioEletto.denominazione', 'Denominazione', add, 200);
    checkText(e.address, 'domicilioEletto.indirizzo', 'Indirizzo dell’ufficio', add, 200);
  }
  if (c.recordsOnly && !minor)
    warn(
      'agliAtti',
      'Valutazione agli atti: il questionario WHODAS 2.0 si compila nel servizio dell’INPS, con le risposte del paziente',
    );

  // Passaggio 5: almeno un documento sanitario, in PDF, al più 2 MB ciascuno.
  if (c.documents.length === 0)
    add(
      'documenti',
      'Manca la documentazione sanitaria: almeno un PDF fra gli allegati del paziente',
    );
  for (const f of c.documents) {
    const pdf = f.mimeType === 'application/pdf' || /\.pdf$/i.test(f.name);
    if (!pdf) add('documenti', `${f.name}: il servizio dell’INPS accetta solo PDF`);
    if (f.size > DISABILITY_FILE_MAX) add('documenti', `${f.name}: più di 2 MB`);
    else if (f.size > DISABILITY_FILE_WARN)
      warn(
        'documenti',
        `${f.name}: vicino ai 2 MB; se il servizio dell’INPS lo rifiuta, va ridotto`,
      );
  }

  checkDoctor(d, add);
  return { problems, warnings };
}

/**
 * I controlli del certificato di prima (D436): i contenuti della circolare INPS n. 42/2025, par.
 * 1.1, e i campi obbligatori del servizio (le schermate del 9/12/2026). Vale per chi ha almeno 70
 * anni con le due condizioni, fino al 31/12/2027. Niente documento, recapiti, rappresentante e
 * allegati: nel certificato di prima non ci sono; i documenti si allegano con un altro servizio
 * dell'INPS (circolare 42/2025, par. 1.15).
 */
function checkPreReformCertificate(
  c: DisabilityCertificateInput,
  ctx: { today: string; knownCodes?: ReadonlySet<string> | null },
): DisabilityCheck {
  const problems: WorkInjuryIssue[] = [];
  const add: IssueSink = (field, message) => problems.push({ field, message });
  const { today } = ctx;
  const d = c.doctor;
  const dayOk = checkDay(d.date, 'medico.data', 'la data del certificato', add, true);
  if (dayOk && d.date! > today) add('medico.data', 'Data del certificato: non dopo oggi');
  const day = certificateDay(c, today);
  if (day > PRE_REFORM_LAST_DAY)
    add(
      'procedura',
      'Il certificato di prima della riforma vale fino al 31/12/2027 (messaggio INPS n. 1377/2026)',
    );

  // La condizione di non autosufficienza: almeno 70 anni e le due condizioni.
  const p = c.patient;
  const birthOk = checkIdentity(p, day, add);
  if (birthOk && ageOn(p.birthDate!, day) < DISABILITY_ELDERLY_AGE)
    add(
      'procedura',
      'Il certificato di prima della riforma vale per chi ha almeno 70 anni alla data del certificato (legge 50/2026)',
    );
  checkElderlyAnswers(c, add);
  if (c.elderly.chronicDisease === false || c.elderly.functionalDecline === false)
    add(
      'procedura',
      'Senza tutte e due le condizioni vale il certificato della riforma (legge 50/2026)',
    );

  // Sezione 1: i dati del soggetto.
  const pr = c.preReform;
  if (!pr.sex) add('paziente.sesso', 'Paziente: manca il sesso');
  else if (pr.sex !== 'M' && pr.sex !== 'F') add('paziente.sesso', 'Sesso: M o F');
  checkAddress(p.residence, 'residenza', 'Residenza', add);
  if (blank(pr.asl)) add('paziente.asl', 'Manca l’ASL di appartenenza');
  else checkText(pr.asl, 'paziente.asl', 'ASL di appartenenza', add, null);
  if (p.domicile) checkAddress(p.domicile, 'domicilio', 'Domicilio', add);

  // Sezione 2: gli elementi clinici e gli ulteriori elementi di rilievo.
  if (blank(c.diagnosis)) add('diagnosi', 'Manca la diagnosi');
  const texts = [
    [c.history, 'anamnesi', 'Anamnesi'],
    [pr.objectivity, 'obiettivita', 'Obiettività'],
    [c.diagnosis, 'diagnosi', 'Diagnosi'],
    [pr.furtherSpecification, 'specificazione', 'Ulteriore specificazione della patologia'],
    [pr.therapy, 'terapia', 'Terapia'],
    [pr.commissionSpecialist, 'specialista', 'Specialista in commissione'],
  ] as const;
  for (const [value, field, label] of texts) checkText(value, field, label, add, null);
  checkCodes(c, ctx.knownCodes, add);

  // Il fine della domanda e le attestazioni.
  if (pr.purposes.length === 0)
    add('finalita', 'Manca il fine della domanda: invalidità civile, cecità, sordità o le altre');
  for (const x of pr.purposes)
    if (!(PRE_REFORM_PURPOSES as readonly string[]).includes(x))
      add('finalita', `Fine della domanda non previsto: ${x}`);
  for (const [key, field, label] of [
    [
      'walking',
      'deambulazione',
      'impossibilitata a deambulare senza l’aiuto permanente di un accompagnatore',
    ],
    [
      'dailyLife',
      'attiQuotidiani',
      'non in grado di compiere gli atti quotidiani della vita senza assistenza continua',
    ],
  ] as const) {
    const v = pr[key];
    if (v === null) add(field, `Dire se la persona è ${label}`);
    else if (!(PRE_REFORM_ANSWERS as readonly string[]).includes(v))
      add(field, `Risposta non prevista: ${v}`);
  }
  if (pr.anffas === null)
    add('anffas', 'Dire se la persona è affetta da patologia di competenza ANFFAS');
  for (const x of c.declarations)
    if (!(PRE_REFORM_DECLARATIONS as readonly string[]).includes(x))
      add('certifica', `Attestazione non prevista nel certificato di prima: ${x}`);
  if (pr.intellectualDisability) {
    if (blank(pr.intellectualDisability.code))
      add(
        'disabilitaIntellettiva',
        'Disabilità intellettiva e/o relazionale: manca il codice ICD-9-CM',
      );
    else checkCode(pr.intellectualDisability.code, 'disabilitaIntellettiva', ctx.knownCodes, add);
  }

  checkDoctor(d, add);
  return { problems, warnings: [] };
}

/**
 * Una voce della documentazione da allegare del DM 10 aprile 2025, n. 94 (banca dati
 * `documentazione_disabilita`, D427).
 */
export interface DisabilityDocumentationEntry {
  pathology: string;
  /** La categoria ICD-9-CM che la riconosce (250, 299, 340). */
  category: string;
  /** Le quinte cifre che la escludono, separate da spazi (per il diabete, il tipo I: 1 e 3). */
  excludedFifthDigits: string | null;
  /** 2.1 da allegare, 2.2 da allegare se disponibile. */
  part: string;
  /** 0 paragrafo, 1 voce, 2 voce sotto la precedente, 3 voce numerata sotto la precedente. */
  level: number;
  item: string;
  position: number;
}

/** Il codice appartiene alla categoria, senza le quinte cifre escluse. */
export function codeInCategory(code: string, category: string, excluded: string | null): boolean {
  const c = code.trim().toUpperCase();
  if (c !== category && !c.startsWith(`${category}.`)) return false;
  const fifth = /^\d{3}\.\d(\d)$/.exec(c)?.[1];
  return !(fifth && excluded && excluded.split(/[\s,]+/).includes(fifth));
}

/**
 * Le patologie del DM 94/2025 riconosciute nei codici scelti, ciascuna con i suoi codici e le sue
 * voci nell'ordine del decreto.
 */
export function documentationFor(
  codes: readonly string[],
  entries: readonly DisabilityDocumentationEntry[],
): { pathology: string; codes: string[]; entries: DisabilityDocumentationEntry[] }[] {
  const out = new Map<
    string,
    { pathology: string; codes: string[]; entries: DisabilityDocumentationEntry[] }
  >();
  const sorted = [...entries].sort((a, b) => a.position - b.position);
  for (const e of sorted) {
    const matching = codes.filter((c) => codeInCategory(c, e.category, e.excludedFifthDigits));
    if (matching.length === 0) continue;
    const group = out.get(e.pathology) ?? { pathology: e.pathology, codes: [], entries: [] };
    for (const c of matching)
      if (!group.codes.includes(c.trim().toUpperCase())) group.codes.push(c.trim().toUpperCase());
    group.entries.push(e);
    out.set(e.pathology, group);
  }
  return [...out.values()];
}

export const DISABILITY_CERTIFICATE_STATUSES = ['draft', 'sent', 'discarded'] as const;
export type DisabilityCertificateStatus = (typeof DISABILITY_CERTIFICATE_STATUSES)[number];
export const DISABILITY_CERTIFICATE_STATUS_LABELS: Record<DisabilityCertificateStatus, string> = {
  draft: 'Da inviare',
  sent: 'Inviato all’INPS',
  discarded: 'Scartato',
};

export type DisabilityCertificateEvent = 'edit' | 'record_sending' | 'discard';
export type DisabilityCertificateTransition =
  { ok: true; to: DisabilityCertificateStatus } | { ok: false; reason: string };

/**
 * Bozza: si modifica, si registra l'invio, si scarta. Inviato: niente più; l'INPS non annulla un
 * certificato trasmesso, si manda un certificato integrativo (FAQ n. 8). Scartato: niente più.
 */
export function disabilityCertificateTransition(
  from: DisabilityCertificateStatus,
  event: DisabilityCertificateEvent,
): DisabilityCertificateTransition {
  if (from === 'draft') {
    if (event === 'edit') return { ok: true, to: 'draft' };
    if (event === 'record_sending') return { ok: true, to: 'sent' };
    return { ok: true, to: 'discarded' };
  }
  if (from === 'sent')
    return {
      ok: false,
      reason:
        'Certificato già inviato all’INPS: non si modifica né si scarta; per correggerlo si manda un certificato integrativo',
    };
  return { ok: false, reason: 'Certificato scartato: non si modifica' };
}
