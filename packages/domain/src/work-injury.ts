import { checkFiscalCode, fiscalCodeFacts } from './codice-fiscale';

/**
 * Certificato medico di infortunio sul lavoro all'INAIL (D318). Il medico che presta la prima
 * assistenza lo manda all'INAIL per via telematica, entro le 24 del giorno dopo la visita (art. 53
 * del DPR 1124/1965, modificato dall'art. 21, c. 1, lett. b, del d.lgs. 151/2015; manuale utente
 * INAIL «Certificati medici di infortunio» V1.05 del 13/05/2026). Il servizio è nazionale: sta
 * nel nucleo.
 *
 * Campi, formati e controlli dalle specifiche dello schema XML dei certificati di infortunio,
 * versione 2.1 in vigore dal 13/05/2026 (foglio «SpecificheXSD-CertificatiInfortunioOfflineV2.1»,
 * schema «CertificatiInfortunioOffLineV2_1»): lo stesso contenuto vale per l'invio tramite file
 * sul sito dell'INAIL e per il servizio di cooperazione applicativa. La circolare INAIL n. 17 del
 * 29/04/2026 conferma il modello unico (primo, continuativo, definitivo) e la ripresa del lavoro
 * alla fine della prognosi senza un certificato definitivo obbligatorio.
 *
 * Sono controlli di forma, ripetuti prima dell'invio perché l'errore si veda subito: nessuna
 * valutazione clinica (regola 3).
 */

/** Tipi di certificato (PCDType dello schema 2.1; le «riammissioni in temporanea» sono tolte). */
export const WORK_INJURY_TYPES = ['P', 'C', 'D'] as const;
export type WorkInjuryType = (typeof WORK_INJURY_TYPES)[number];
export const WORK_INJURY_TYPE_LABELS: Record<WorkInjuryType, string> = {
  P: 'Primo',
  C: 'Continuativo',
  D: 'Definitivo',
};

/** Codice della nazione Italia nelle tabelle dell'INAIL (specifiche 2.1: «'W001' (Italia)»). */
export const INAIL_ITALY = 'W001';

/** Versione dello schema XML (VersioneType). */
export const WORK_INJURY_SCHEMA_VERSION = '2.1';

/** Certificati al più in un file per l'invio tramite file (ElencoCertificatiType, maxOccurs). */
export const WORK_INJURY_FILE_MAX = 20;

/** Lunghezze massime dei campi di testo, dai tipi dello schema 2.1. */
export const WORK_INJURY_LIMITS = {
  /** IdentificativoCertificatoType. */
  identifier: 20,
  /** Stringa30Type e Stringa30TypeNoBlank. */
  name: 30,
  /** Cittadinanza, Presso: Stringa80Type. */
  citizenship: 80,
  careOf: 80,
  /** IndirizzoType, IndirizzoDatoreType. */
  street: 50,
  /** ComuneEstero, MansioneAttuale, RagioneSociale. */
  foreignTown: 70,
  task: 70,
  employer: 70,
  /** LuogoEvento: Stringa130Type. */
  eventPlace: 130,
  /** Stringa400Type. */
  diagnosis: 400,
  prescriptions: 400,
  doctorNotes: 400,
  priorInjuries: 400,
  disabilities: 400,
  hospital: 400,
  /** Stringa600Type. */
  objectiveExam: 600,
  causes: 600,
  examsDone: 600,
  /** EmailType. */
  email: 200,
  /** NazioneType. */
  nation: 4,
} as const;

/** Formati dello schema 2.1 (UtilTypes). */
export const WORK_INJURY_PATTERNS = {
  istat: /^\d{6}$/,
  postalCode: /^\d{5}$/,
  asl: /^[a-zA-Z]{2}\d{3}$/,
  houseNumber: /^[a-zA-Z0-9/.\\-]{1,5}$/,
  email: /^[^@]+@[^.]+\..+$/,
  phonePrefix: /^[0-9+]{0,5}$/,
  phoneNumber: /^[0-9]{0,15}$/,
  /**
   * Ore e minuti: il servizio dei gestionali li vuole così (oraEvento e minutiEvento, specifiche
   * IRest Gest 1.1); il file XML aggiunge i secondi «00» (xs:time).
   */
  time: /^([01][0-9]|2[0-3]):[0-5][0-9]$/,
} as const;

/** Data più antica ammessa (DateType: minInclusive 1900-01-01). */
export const WORK_INJURY_MIN_DATE = '1900-01-01';

/** Comune italiano (codice ISTAT) o estero (nazione e nome), come DatiComunaliType. */
export interface WorkInjuryPlace {
  /** Codice della nazione nelle tabelle dell'INAIL: W001 per l'Italia. */
  nation: string;
  istatCode?: string | null;
  foreignTown?: string | null;
}

export interface WorkInjuryAddress {
  street?: string | null;
  number?: string | null;
  postalCode?: string | null;
  place?: WorkInjuryPlace | null;
  /** Codice dell'ASL nelle tabelle dell'INAIL (due lettere e tre cifre). */
  asl?: string | null;
}

export interface WorkInjuryPhone {
  /** Senza gli zeri iniziali, per esempio 39. */
  prefix: string;
  number: string;
}

/** I quattro casi della prognosi (la scelta dello schema 2.1, più «nessuna»). */
export const WORK_INJURY_PROGNOSIS_KINDS = ['normal', 'absent', 'reserved', 'none'] as const;

/** Prognosi: normale (periodo), assente, riservata; nessuna solo con malattia infettiva o decesso. */
export type WorkInjuryPrognosis =
  | { kind: 'normal'; start?: string | null; end?: string | null }
  | { kind: 'absent' }
  | { kind: 'reserved'; start?: string | null }
  | { kind: 'none' };

export interface WorkInjuryInput {
  identifier: string;
  type: WorkInjuryType;
  /** Comune della visita e del rilascio (codice ISTAT). */
  visitIstat: string;
  visitDate: string;
  infectiousDisease: boolean;
  deathDate?: string | null;
  judicialAutopsy?: boolean | null;
  diagnosticFinding?: boolean | null;
  priorInjuries?: boolean | null;
  priorInjuriesNotes?: string | null;
  objectiveExam?: string | null;
  diagnosis: string;
  prognosis: WorkInjuryPrognosis;
  prescriptions?: string | null;
  doctorNotes?: string | null;
  recognizedDisabilities?: boolean | null;
  recognizedDisabilitiesNotes?: string | null;
  hospitalized?: boolean | null;
  hospital?: string | null;
  event: {
    date: string;
    /** hh:mm */
    time?: string | null;
    /** Località dei lavori, unità produttiva, struttura, nave o altro luogo. */
    place: string;
    location: WorkInjuryPlace;
    street?: string | null;
    number?: string | null;
    leftWorkDate?: string | null;
    leftWorkTime?: string | null;
    causes: string;
    examsDone?: string | null;
  };
  employer: {
    name?: string | null;
    street?: string | null;
    number?: string | null;
    postalCode?: string | null;
    istatCode?: string | null;
    asl?: string | null;
    task?: string | null;
  };
  doctor: { fiscalCode: string; lastName: string; firstName: string };
  worker: {
    fiscalCode: string;
    lastName: string;
    firstName: string;
    sex: 'M' | 'F';
    birthDate: string;
    /** Codice della cittadinanza nelle tabelle dell'INAIL. */
    citizenship: string;
    birthPlace: WorkInjuryPlace;
    email?: string | null;
    pec?: string | null;
    phone?: WorkInjuryPhone | null;
    mobile?: WorkInjuryPhone | null;
    residence: WorkInjuryAddress;
    /** Solo se diverso dalla residenza, o se si risiede all'estero. */
    domicile?: WorkInjuryAddress | null;
    /** Domicilio scelto per le cure, solo se diverso. */
    careDomicile?: (WorkInjuryAddress & { careOf?: string | null }) | null;
  };
}

export interface WorkInjuryIssue {
  /** Il campo, con il nome dello schema dell'INAIL. */
  field: string;
  message: string;
}

const DAY = 86_400_000;
const toTime = (iso: string) => Date.parse(`${iso}T12:00:00Z`);
const addDays = (iso: string, n: number) =>
  new Date(toTime(iso) + n * DAY).toISOString().slice(0, 10);
const blank = (s: string | null | undefined) => !s || !s.trim();
const isoDate = /^\d{4}-\d{2}-\d{2}$/;
/** Il giorno esiste: Date.parse accetta il 30 febbraio e lo sposta al 2 marzo. */
const realDay = (iso: string) =>
  !Number.isNaN(toTime(iso)) && new Date(toTime(iso)).toISOString().slice(0, 10) === iso;

/**
 * Termine di invio: le 24 del giorno dopo la visita («contestualmente alla sua compilazione,
 * cioè nell'arco temporale massimo delle ore 24 del giorno successivo alla prestazione», manuale
 * V1.05, § 2.3). È l'ultimo giorno utile, compreso.
 */
export function workInjuryDeadline(visitDate: string): string {
  return addDays(visitDate, 1);
}

/** A che punto è il termine: in tempo, ultimo giorno, scaduto. */
export function workInjuryDeadlineState(
  visitDate: string,
  today: string,
): 'in_time' | 'last_day' | 'late' {
  const deadline = workInjuryDeadline(visitDate);
  if (today > deadline) return 'late';
  return today === deadline ? 'last_day' : 'in_time';
}

/** Giorni di prognosi, estremi compresi. */
export function workInjuryPrognosisDays(start: string, end: string): number {
  return Math.round((toTime(end) - toTime(start)) / DAY) + 1;
}

/**
 * Identificativo del certificato dato dal medico (IdentificativoCertificatoUtente): progressivo,
 * mai azzerato a inizio anno, univoco; i «buchi» nella numerazione sono ammessi (specifiche 2.1,
 * foglio «IdentificativoCertificatoUtente», punti 2–5). Qui il numero progressivo del medico.
 */
export function workInjuryIdentifier(sequence: number): string {
  if (!Number.isInteger(sequence) || sequence < 1) throw new Error('Progressivo non valido');
  return String(sequence);
}

/**
 * Protocollo dell'INAIL, come nell'esempio del manuale V1.05 (§ 7): «E.INAIL», codice della sede
 * competente, data dell'invio, numero di protocollo. Il numero delle cifre non è scritto: si
 * controlla solo la struttura.
 */
export const INAIL_PROTOCOL_PATTERN = /^E\.INAIL\.\d+\.\d{2}\/\d{2}\/\d{4}\.\d+$/;

function checkPlace(
  p: WorkInjuryPlace | null | undefined,
  field: string,
  label: string,
  add: (field: string, message: string) => void,
) {
  if (!p || blank(p.nation)) {
    add(`${field}.Nazione`, `${label}: manca la nazione`);
    return;
  }
  if (p.nation.trim().length > WORK_INJURY_LIMITS.nation)
    add(`${field}.Nazione`, `${label}: codice della nazione di al più 4 caratteri`);
  checkChars(p.nation, `${field}.Nazione`, `${label}, nazione`, add);
  const italy = p.nation.trim().toUpperCase() === INAIL_ITALY;
  if (italy) {
    if (blank(p.istatCode)) add(`${field}.CodiceISTAT`, `${label}: manca il comune (codice ISTAT)`);
    else if (!WORK_INJURY_PATTERNS.istat.test(p.istatCode!.trim()))
      add(`${field}.CodiceISTAT`, `${label}: il codice ISTAT del comune ha sei cifre`);
    if (!blank(p.foreignTown))
      add(`${field}.ComuneEstero`, `${label}: il comune estero solo fuori dall'Italia`);
  } else {
    if (!blank(p.istatCode))
      add(`${field}.CodiceISTAT`, `${label}: il codice ISTAT solo per un comune italiano`);
    if (blank(p.foreignTown)) add(`${field}.ComuneEstero`, `${label}: manca il comune estero`);
    else
      checkText(
        p.foreignTown,
        WORK_INJURY_LIMITS.foreignTown,
        `${field}.ComuneEstero`,
        `${label}, comune estero`,
        add,
      );
  }
}

/**
 * Un carattere che XML 1.0 non ammette: i controlli diversi da tabulazione, a capo e ritorno
 * carrello, U+FFFE, U+FFFF e le metà di un carattere senza l'altra metà. Un testo incollato da un
 * altro programma può portarne uno, e nel file per l'INAIL renderebbe illeggibile tutto il file.
 */
export function hasInvalidXmlCharacter(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x20 && c !== 0x09 && c !== 0x0a && c !== 0x0d) return true;
    if (c === 0xfffe || c === 0xffff) return true;
    if (c >= 0xdc00 && c <= 0xdfff) return true;
    if (c >= 0xd800 && c <= 0xdbff) {
      const next = s.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      i++;
    }
  }
  return false;
}

function checkChars(
  value: string | null | undefined,
  field: string,
  label: string,
  add: (field: string, message: string) => void,
) {
  if (value && hasInvalidXmlCharacter(value))
    add(field, `${label}: contiene un carattere non ammesso`);
}

function checkText(
  value: string | null | undefined,
  max: number,
  field: string,
  label: string,
  add: (field: string, message: string) => void,
) {
  if (value && value.trim().length > max) add(field, `${label}: al più ${max} caratteri`);
  checkChars(value, field, label, add);
}

function checkDate(
  value: string | null | undefined,
  field: string,
  label: string,
  add: (field: string, message: string) => void,
): boolean {
  if (blank(value)) return false;
  if (!isoDate.test(value!) || !realDay(value!)) {
    add(field, `${label}: data non valida`);
    return false;
  }
  if (value! < WORK_INJURY_MIN_DATE) {
    add(field, `${label}: non prima del 01/01/1900`);
    return false;
  }
  return true;
}

/**
 * Indirizzo di residenza, domicilio o domicilio per le cure. In Italia servono via, civico, CAP,
 * comune e ASL; all'estero la via e il civico (residenza) o il comune estero, mai CAP e ASL.
 */
function checkAddress(
  a: WorkInjuryAddress | null | undefined,
  field: string,
  label: string,
  required: boolean,
  add: (field: string, message: string) => void,
) {
  const given =
    !!a &&
    (!blank(a.street) ||
      !blank(a.number) ||
      !blank(a.postalCode) ||
      !blank(a.asl) ||
      !!a.place?.nation?.trim());
  if (!given) {
    if (required) add(field, `${label}: manca`);
    return;
  }
  const nation = a.place?.nation?.trim().toUpperCase() ?? '';
  if (required || nation) checkPlace(a.place, `${field}.DatiComunali`, label, add);
  const italy = nation === INAIL_ITALY;
  if (italy || required) {
    if (blank(a.street)) add(`${field}.Indirizzo`, `${label}: manca la via`);
    if (blank(a.number)) add(`${field}.Civico`, `${label}: manca il numero civico`);
  }
  checkText(a.street, WORK_INJURY_LIMITS.street, `${field}.Indirizzo`, `${label}, via`, add);
  if (!blank(a.number) && !WORK_INJURY_PATTERNS.houseNumber.test(a.number!.trim()))
    add(
      `${field}.Civico`,
      `${label}: numero civico di 1–5 caratteri fra lettere, cifre, «/», «.» e «-»`,
    );
  if (italy) {
    if (blank(a.postalCode)) add(`${field}.Cap`, `${label}: manca il CAP`);
    if (blank(a.asl)) add(`${field}.ASL`, `${label}: manca l'ASL`);
  } else if (nation) {
    if (!blank(a.postalCode)) add(`${field}.Cap`, `${label}: il CAP solo in Italia`);
    if (!blank(a.asl)) add(`${field}.ASL`, `${label}: l'ASL solo in Italia`);
  }
  if (!blank(a.postalCode) && !WORK_INJURY_PATTERNS.postalCode.test(a.postalCode!.trim()))
    add(`${field}.Cap`, `${label}: il CAP ha cinque cifre`);
  if (!blank(a.asl) && !WORK_INJURY_PATTERNS.asl.test(a.asl!.trim()))
    add(`${field}.ASL`, `${label}: il codice dell'ASL ha due lettere e tre cifre`);
}

function checkPhone(
  p: WorkInjuryPhone | null | undefined,
  field: string,
  label: string,
  add: (field: string, message: string) => void,
): boolean {
  if (!p || (blank(p.prefix) && blank(p.number))) return false;
  if (blank(p.prefix) || blank(p.number)) {
    add(field, `${label}: servono il prefisso internazionale e il numero`);
    return false;
  }
  if (!WORK_INJURY_PATTERNS.phonePrefix.test(p.prefix.trim()) || p.prefix.trim().startsWith('0'))
    add(
      `${field}.PrefissoInternazionale`,
      `${label}: prefisso internazionale senza gli zeri iniziali, per esempio 39`,
    );
  if (!WORK_INJURY_PATTERNS.phoneNumber.test(p.number.trim()))
    add(`${field}.Numero`, `${label}: solo cifre, al più 15`);
  return true;
}

/** Chi riceve un problema trovato dai controlli: il campo e il messaggio. */
export type IssueSink = (field: string, message: string) => void;

/**
 * Il medico certificatore: codice fiscale, cognome e nome (schema 2.1, MedicoType). Vale anche per
 * il certificato di malattia professionale (D320).
 */
export function checkInailDoctor(
  d: { fiscalCode: string; lastName: string; firstName: string },
  add: IssueSink,
) {
  if (!checkFiscalCode(d.fiscalCode ?? '').valid)
    add('Medico.CodiceFiscale', 'Medico: codice fiscale non valido');
  for (const [key, label] of [
    ['lastName', 'cognome'],
    ['firstName', 'nome'],
  ] as const) {
    const v = d[key]?.trim() ?? '';
    const field = `Medico.${key === 'lastName' ? 'Cognome' : 'Nome'}`;
    if (!v) add(field, `Medico: manca il ${label}`);
    else if (v.length > WORK_INJURY_LIMITS.name)
      add(field, `Medico: ${label} di al più ${WORK_INJURY_LIMITS.name} caratteri`);
    checkChars(v, field, `Medico, ${label}`, add);
  }
}

/**
 * Il lavoratore: anagrafica, recapiti, residenza, domicilio e domicilio per le cure, con le regole
 * dello schema 2.1. Vale anche per il certificato di malattia professionale (D320), che chiede gli
 * stessi dati (manuale «Certificati di malattia professionale online» V1.1, § 4.1).
 */
export function checkInailWorker(w: WorkInjuryInput['worker'], add: IssueSink) {
  if (!checkFiscalCode(w.fiscalCode ?? '').valid)
    add('Lavoratore.Anagrafica.CodiceFiscale', 'Lavoratore: codice fiscale non valido');
  for (const [key, field, label] of [
    ['lastName', 'Cognome', 'cognome'],
    ['firstName', 'Nome', 'nome'],
  ] as const) {
    const v = w[key]?.trim() ?? '';
    if (!v) add(`Lavoratore.Anagrafica.${field}`, `Lavoratore: manca il ${label}`);
    else if (v.length > WORK_INJURY_LIMITS.name)
      add(
        `Lavoratore.Anagrafica.${field}`,
        `Lavoratore: ${label} di al più ${WORK_INJURY_LIMITS.name} caratteri`,
      );
    checkChars(v, `Lavoratore.Anagrafica.${field}`, `Lavoratore, ${label}`, add);
  }
  if (w.sex !== 'M' && w.sex !== 'F')
    add('Lavoratore.Anagrafica.Sesso', 'Lavoratore: manca il sesso');
  checkDate(w.birthDate, 'Lavoratore.Anagrafica.DataNascita', 'Data di nascita', add);
  if (blank(w.citizenship))
    add('Lavoratore.Anagrafica.Cittadinanza', 'Lavoratore: manca la cittadinanza');
  checkText(
    w.citizenship,
    WORK_INJURY_LIMITS.citizenship,
    'Lavoratore.Anagrafica.Cittadinanza',
    'Cittadinanza',
    add,
  );
  checkPlace(w.birthPlace, 'Lavoratore.Anagrafica.DatiComunali', 'Luogo di nascita', add);
  for (const [value, field, label] of [
    [w.email, 'Email', 'Email'],
    [w.pec, 'Pec', 'PEC'],
  ] as const) {
    if (blank(value)) continue;
    if (
      value!.trim().length > WORK_INJURY_LIMITS.email ||
      !WORK_INJURY_PATTERNS.email.test(value!.trim())
    )
      add(`Lavoratore.Anagrafica.${field}`, `${label} del lavoratore non valida`);
    checkChars(value, `Lavoratore.Anagrafica.${field}`, `${label} del lavoratore`, add);
  }
  const phone = checkPhone(
    w.phone,
    'Lavoratore.DomicilioLavoratore.RecapitiTelefonici.Telefono',
    'Telefono',
    add,
  );
  const mobile = checkPhone(
    w.mobile,
    'Lavoratore.DomicilioLavoratore.RecapitiTelefonici.Cellulare',
    'Cellulare',
    add,
  );
  if (!phone && !mobile && blank(w.email) && blank(w.pec))
    add(
      'Lavoratore.Recapiti',
      'Serve almeno un recapito del lavoratore: telefono, cellulare, email o PEC',
    );

  checkAddress(w.residence, 'Lavoratore.ResidenzaLavoratore', 'Residenza', true, add);
  const abroad =
    !!w.residence?.place?.nation?.trim() &&
    w.residence.place.nation.trim().toUpperCase() !== INAIL_ITALY;
  if (abroad) {
    const domNation = w.domicile?.place?.nation?.trim().toUpperCase() ?? '';
    if (domNation !== INAIL_ITALY)
      add(
        'Lavoratore.DomicilioLavoratore',
        'Con la residenza all’estero serve il domicilio in Italia',
      );
  }
  checkAddress(w.domicile, 'Lavoratore.DomicilioLavoratore', 'Domicilio', abroad, add);
  checkAddress(
    w.careDomicile,
    'Lavoratore.DomicilioCureLavoratore',
    'Domicilio per le cure',
    false,
    add,
  );
  checkText(
    w.careDomicile?.careOf,
    WORK_INJURY_LIMITS.careOf,
    'Lavoratore.DomicilioCureLavoratore.Presso',
    'Presso',
    add,
  );
}

/**
 * I controlli delle specifiche 2.1 ripetuti prima dell'invio, con le regole fra i campi (colonna
 * «Note/Controlli»). Restano dell'INAIL quelli che chiedono i suoi archivi: codici nelle sue
 * tabelle (comuni, ASL, CAP, nazioni, cittadinanze), comune di nascita valido alla data di
 * nascita, identificativo già usato.
 */
export function checkWorkInjury(c: WorkInjuryInput, ctx: { today: string }): WorkInjuryIssue[] {
  const issues: WorkInjuryIssue[] = [];
  const add = (field: string, message: string) => issues.push({ field, message });

  checkInailDoctor(c.doctor, add);

  // Dati del certificato.
  const id = c.identifier?.trim() ?? '';
  if (!id) add('IdentificativoCertificatoUtente', 'Manca l’identificativo del certificato');
  else if (id.length > WORK_INJURY_LIMITS.identifier)
    add(
      'IdentificativoCertificatoUtente',
      `Identificativo di al più ${WORK_INJURY_LIMITS.identifier} caratteri`,
    );
  checkChars(id, 'IdentificativoCertificatoUtente', 'Identificativo', add);
  if (!WORK_INJURY_TYPES.includes(c.type))
    add('TipoCertificato', 'Tipo di certificato: primo, continuativo o definitivo');
  if (blank(c.visitIstat)) add('CodiceISTAT', 'Manca il comune della visita (codice ISTAT)');
  else if (!WORK_INJURY_PATTERNS.istat.test(c.visitIstat.trim()))
    add('CodiceISTAT', 'Comune della visita: il codice ISTAT ha sei cifre');
  const visit = checkDate(c.visitDate, 'DataVisita', 'Data della visita', add);
  if (blank(c.visitDate)) add('DataVisita', 'Manca la data della visita');
  else if (visit && c.visitDate > ctx.today) add('DataVisita', 'Data della visita: non dopo oggi');
  const death = checkDate(c.deathDate, 'DataDecesso', 'Data del decesso', add);
  const event = checkDate(c.event.date, 'Evento.DataEvento', 'Data dell’evento', add);
  const eventLabel = c.infectiousDisease
    ? 'Data di manifestazione della malattia'
    : 'Data dell’evento';
  if (blank(c.event.date)) add('Evento.DataEvento', `Manca la ${eventLabel.toLowerCase()}`);
  else if (event && c.event.date > ctx.today)
    add('Evento.DataEvento', `${eventLabel}: non dopo oggi`);
  if (death) {
    if (c.deathDate! > ctx.today) add('DataDecesso', 'Data del decesso: non dopo oggi');
    if (event && c.deathDate! < c.event.date)
      add('DataDecesso', `Data del decesso: non prima della ${eventLabel.toLowerCase()}`);
  }
  if (c.judicialAutopsy && !death)
    add('AutopsiaGiudiziaria', 'Autopsia giudiziaria: solo con la data del decesso');
  if (c.diagnosticFinding && !death)
    add('RiscontroDiagnostico', 'Riscontro diagnostico: solo con la data del decesso');
  checkText(
    c.priorInjuriesNotes,
    WORK_INJURY_LIMITS.priorInjuries,
    'DescrizioneEsitoLesioni',
    'Esiti di altre lesioni o malattie',
    add,
  );
  const reserved = c.prognosis?.kind === 'reserved';
  if (blank(c.objectiveExam) && !death && !c.infectiousDisease && !reserved)
    add('EsameObiettivo', 'Manca l’esame obiettivo');
  checkText(
    c.objectiveExam,
    WORK_INJURY_LIMITS.objectiveExam,
    'EsameObiettivo',
    'Esame obiettivo',
    add,
  );
  if (blank(c.diagnosis)) add('Diagnosi', 'Manca la diagnosi');
  checkText(c.diagnosis, WORK_INJURY_LIMITS.diagnosis, 'Diagnosi', 'Diagnosi', add);

  // Prognosi: normale, assente o riservata; nessuna solo con malattia infettiva o decesso.
  const p: WorkInjuryPrognosis = c.prognosis ?? { kind: 'none' };
  if (!(WORK_INJURY_PROGNOSIS_KINDS as readonly string[]).includes(p.kind))
    add('PrognosiNormale', 'Prognosi: periodo, assenza di prognosi, prognosi riservata o nessuna');
  if (p.kind === 'none' && !c.infectiousDisease && !death)
    add('PrognosiNormale', 'Manca la prognosi: periodo, assenza di prognosi o prognosi riservata');
  if (p.kind === 'absent' && death)
    add('AssenzaPrognosi', 'Con la data del decesso non si indica l’assenza di prognosi');
  if (p.kind === 'reserved' && death)
    add('PrognosiRiservata', 'Con la data del decesso non si indica la prognosi riservata');
  if (p.kind === 'normal' || p.kind === 'reserved') {
    // Nello schema il periodo (PrognosiNormaleType) vuole sempre le due date; con il decesso è
    // facoltativo il periodo intero, non una delle due date.
    const field = `${p.kind === 'normal' ? 'PrognosiNormale' : 'PrognosiRiservata'}.DataInizioPrognosi`;
    const start = checkDate(p.start, field, 'Inizio della prognosi', add);
    if (p.kind === 'normal' && blank(p.start)) add(field, 'Manca l’inizio della prognosi');
    if (start) {
      if (visit && p.start! > c.visitDate)
        add(field, 'Inizio della prognosi: non dopo la data della visita');
      if (event && p.start! < c.event.date)
        add(field, `Inizio della prognosi: non prima della ${eventLabel.toLowerCase()}`);
    }
    if (p.kind === 'normal') {
      const end = checkDate(p.end, 'PrognosiNormale.DataFinePrognosi', 'Fine della prognosi', add);
      if (blank(p.end)) add('PrognosiNormale.DataFinePrognosi', 'Manca la fine della prognosi');
      if (end && start && p.end! < p.start!)
        add('PrognosiNormale.DataFinePrognosi', 'Fine della prognosi: non prima dell’inizio');
      if (end && death && p.end !== c.deathDate)
        add(
          'PrognosiNormale.DataFinePrognosi',
          'Con il decesso, la fine della prognosi è la data del decesso',
        );
    }
  }
  checkText(c.prescriptions, WORK_INJURY_LIMITS.prescriptions, 'Prescrizioni', 'Prescrizioni', add);
  checkText(
    c.doctorNotes,
    WORK_INJURY_LIMITS.doctorNotes,
    'OsservazioniMedico',
    'Osservazioni del medico',
    add,
  );
  checkText(
    c.recognizedDisabilitiesNotes,
    WORK_INJURY_LIMITS.disabilities,
    'DescrizioneInvaliditaRiconosciute',
    'Invalidità riconosciute',
    add,
  );
  if (c.hospitalized && blank(c.hospital))
    add('StrutturaRicovero', 'Ricoverato: manca la struttura di ricovero');
  checkText(
    c.hospital,
    WORK_INJURY_LIMITS.hospital,
    'StrutturaRicovero',
    'Struttura di ricovero',
    add,
  );

  // Evento, come dichiarato dal lavoratore.
  if (!blank(c.event.time) && !WORK_INJURY_PATTERNS.time.test(c.event.time!.trim()))
    add('Evento.OraEvento', 'Ora dell’evento: ore e minuti, da 00:00 a 23:59');
  if (blank(c.event.place)) add('Evento.LuogoEvento', 'Manca il luogo dell’evento');
  checkText(
    c.event.place,
    WORK_INJURY_LIMITS.eventPlace,
    'Evento.LuogoEvento',
    'Luogo dell’evento',
    add,
  );
  checkPlace(c.event.location, 'Evento.DatiComunali', 'Comune dell’evento', add);
  checkText(
    c.event.street,
    WORK_INJURY_LIMITS.street,
    'Evento.Indirizzo',
    'Indirizzo dell’evento',
    add,
  );
  if (!blank(c.event.number) && !WORK_INJURY_PATTERNS.houseNumber.test(c.event.number!.trim()))
    add('Evento.Civico', 'Civico dell’evento: 1–5 caratteri fra lettere, cifre, «/», «.» e «-»');
  const noLeave = c.infectiousDisease || p.kind === 'absent';
  const leftDate = checkDate(
    c.event.leftWorkDate,
    'Evento.DataAbbandonoLavoro',
    'Data di abbandono del lavoro',
    add,
  );
  if (noLeave && (!blank(c.event.leftWorkDate) || !blank(c.event.leftWorkTime)))
    add(
      'Evento.DataAbbandonoLavoro',
      'Abbandono del lavoro: non si indica con la malattia infettiva o l’assenza di prognosi',
    );
  if (leftDate && event && c.event.leftWorkDate! < c.event.date)
    add('Evento.DataAbbandonoLavoro', 'Abbandono del lavoro: non prima dell’evento');
  if (!blank(c.event.leftWorkTime) && !WORK_INJURY_PATTERNS.time.test(c.event.leftWorkTime!.trim()))
    add('Evento.OraAbbandonoLavoro', 'Ora di abbandono del lavoro: ore e minuti, da 00:00 a 23:59');
  if (blank(c.event.causes)) add('Evento.CauseCircostanze', 'Mancano le cause e le circostanze');
  checkText(
    c.event.causes,
    WORK_INJURY_LIMITS.causes,
    'Evento.CauseCircostanze',
    'Cause e circostanze',
    add,
  );
  checkText(
    c.event.examsDone,
    WORK_INJURY_LIMITS.examsDone,
    'Evento.Accertamenti',
    'Accertamenti',
    add,
  );

  // Rapporto di lavoro: tutto facoltativo.
  checkText(
    c.employer.name,
    WORK_INJURY_LIMITS.employer,
    'DatoreLavoro.RagioneSociale',
    'Datore di lavoro',
    add,
  );
  checkText(
    c.employer.street,
    WORK_INJURY_LIMITS.street,
    'DatoreLavoro.Domicilio.Indirizzo',
    'Indirizzo del datore di lavoro',
    add,
  );
  checkText(
    c.employer.task,
    WORK_INJURY_LIMITS.task,
    'DatoreLavoro.MansioneAttuale',
    'Mansione',
    add,
  );
  if (
    !blank(c.employer.postalCode) &&
    !WORK_INJURY_PATTERNS.postalCode.test(c.employer.postalCode!.trim())
  )
    add('DatoreLavoro.Domicilio.Cap', 'Datore di lavoro: il CAP ha cinque cifre');
  if (
    !blank(c.employer.istatCode) &&
    !WORK_INJURY_PATTERNS.istat.test(c.employer.istatCode!.trim())
  )
    add('DatoreLavoro.Domicilio.CodiceISTAT', 'Datore di lavoro: il codice ISTAT ha sei cifre');
  if (
    !blank(c.employer.number) &&
    !WORK_INJURY_PATTERNS.houseNumber.test(c.employer.number!.trim())
  )
    add('DatoreLavoro.Domicilio.Civico', 'Datore di lavoro: civico di 1–5 caratteri');
  if (!blank(c.employer.asl) && !WORK_INJURY_PATTERNS.asl.test(c.employer.asl!.trim()))
    add('DatoreLavoro.Domicilio.ASL', 'Datore di lavoro: l’ASL ha due lettere e tre cifre');

  checkInailWorker(c.worker, add);
  return issues;
}

/** Una riga del foglio COMUNI delle tabelle dell'INAIL: un nome di comune in un periodo. */
export interface InailMunicipality {
  istatCode: string;
  name: string;
  provinceAbbr: string | null;
  cadastralCode: string;
  validFrom: string;
  /** Null se il comune c'è ancora. */
  validTo: string | null;
  /** «A» attivo, «I» cessato. */
  status: string;
}

/**
 * Le tabelle di decodifica dell'INAIL che servono ai controlli (D318), lette dal servizio per i
 * codici del certificato: i fogli COMUNI, ISTAT_ASL e SEDI_INAIL_CAP del file dei comuni e la
 * tabella delle nazioni e cittadinanze.
 */
export interface WorkInjuryTables {
  /** Le righe del foglio COMUNI con il codice ISTAT, di tutti i periodi. */
  municipalities(istatCode: string): readonly InailMunicipality[];
  /** I codici delle ASL del comune (foglio ISTAT_ASL); nessuno se il comune non c'è. */
  aslCodes(istatCode: string): readonly string[];
  /** I CAP del comune (foglio SEDI_INAIL_CAP); nessuno se il comune non c'è. */
  postalCodes(istatCode: string): readonly string[];
  /** Il codice Belfiore c'è nella tabella delle nazioni e cittadinanze. */
  hasNation(code: string): boolean;
}

/** La riga del comune che vale alla data: il periodo la comprende. */
export function municipalityAt(
  rows: readonly InailMunicipality[],
  date: string,
): InailMunicipality | null {
  return rows.find((r) => r.validFrom <= date && (r.validTo === null || date <= r.validTo)) ?? null;
}

const periodText = (r: InailMunicipality) =>
  `${r.name}, dal ${itDate(r.validFrom)}${r.validTo ? ` al ${itDate(r.validTo)}` : ''}`;
const itDate = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

const istatOk = (s: string | null | undefined): s is string =>
  !!s && WORK_INJURY_PATTERNS.istat.test(s.trim());
const nationOf = (p: WorkInjuryPlace | null | undefined) => p?.nation?.trim().toUpperCase() ?? '';

/**
 * Un comune italiano o una nazione, nelle tabelle dell'INAIL. Restituisce le righe del comune
 * (nessuna per una nazione estera o un codice scritto male: la forma la controlla checkPlace).
 */
export function inailPlaceRows(
  p: WorkInjuryPlace | null | undefined,
  field: string,
  label: string,
  t: WorkInjuryTables,
  add: IssueSink,
): readonly InailMunicipality[] {
  const nation = nationOf(p);
  if (!nation) return [];
  if (nation === INAIL_ITALY) {
    const istat = p?.istatCode;
    if (!istatOk(istat)) return [];
    const rows = t.municipalities(istat.trim());
    if (!rows.length)
      add(`${field}.CodiceISTAT`, `${label}: il codice ISTAT non è fra i comuni dell’INAIL`);
    return rows;
  }
  if (!t.hasNation(nation))
    add(`${field}.Nazione`, `${label}: il codice della nazione non è nella tabella dell’INAIL`);
  return [];
}

/**
 * Il lavoratore nelle tabelle dell'INAIL: luogo di nascita valido alla data di nascita e uguale a
 * quello del codice fiscale, cittadinanza, ASL e CAP dei comuni di residenza, domicilio e
 * domicilio per le cure. Vale anche per la malattia professionale (D320).
 */
export function checkInailWorkerTables(
  w: WorkInjuryInput['worker'],
  t: WorkInjuryTables,
  add: IssueSink,
) {
  const birthField = 'Lavoratore.Anagrafica.DatiComunali';
  const birthRows = inailPlaceRows(w.birthPlace, birthField, 'Luogo di nascita', t, add);
  const facts = fiscalCodeFacts(w.fiscalCode ?? '');
  const birthNation = nationOf(w.birthPlace);
  if (birthRows.length && isoDate.test(w.birthDate ?? '')) {
    const at = municipalityAt(birthRows, w.birthDate);
    if (!at)
      add(
        `${birthField}.CodiceISTAT`,
        `Luogo di nascita: il comune non era valido alla data di nascita (${birthRows.map(periodText).join('; ')})`,
      );
    else if (facts && facts.placeCode !== at.cadastralCode)
      add(
        'Lavoratore.Anagrafica.CodiceFiscale',
        `Codice fiscale: il codice del luogo di nascita è ${facts.placeCode}, quello di ${at.name} è ${at.cadastralCode}`,
      );
  } else if (birthNation && birthNation !== INAIL_ITALY && facts && facts.placeCode !== birthNation)
    add(
      'Lavoratore.Anagrafica.CodiceFiscale',
      `Codice fiscale: il codice del luogo di nascita è ${facts.placeCode}, quello della nazione di nascita è ${birthNation}`,
    );

  const citizenship = w.citizenship?.trim().toUpperCase() ?? '';
  if (citizenship && !t.hasNation(citizenship))
    add(
      'Lavoratore.Anagrafica.Cittadinanza',
      'Cittadinanza: il codice non è nella tabella delle nazioni e cittadinanze dell’INAIL',
    );

  // Residenza, domicilio e domicilio per le cure: ASL e CAP del comune scelto.
  const address = (a: WorkInjuryAddress | null | undefined, field: string, label: string) => {
    if (!a) return;
    const rows = inailPlaceRows(a.place, `${field}.DatiComunali`, label, t, add);
    if (!rows.length) return;
    const istat = rows[0]!.istatCode;
    const asl = a.asl?.trim().toUpperCase() ?? '';
    if (WORK_INJURY_PATTERNS.asl.test(asl)) {
      const codes = t.aslCodes(istat);
      if (!codes.includes(asl))
        add(
          `${field}.ASL`,
          codes.length
            ? `${label}: l’ASL del comune è ${codes.join(' o ')}`
            : `${label}: il comune non ha un’ASL nelle tabelle dell’INAIL (è cessato?)`,
        );
    }
    const cap = a.postalCode?.trim() ?? '';
    if (WORK_INJURY_PATTERNS.postalCode.test(cap)) {
      const caps = t.postalCodes(istat);
      if (!caps.includes(cap))
        add(
          `${field}.Cap`,
          caps.length
            ? `${label}: il CAP ${cap} non è del comune (${caps.length === 1 ? caps[0] : `${caps.length} CAP: ${caps.slice(0, 3).join(', ')}${caps.length > 3 ? ', …' : ''}`})`
            : `${label}: il comune non ha CAP nelle tabelle dell’INAIL (è cessato?)`,
        );
    }
  };
  address(w.residence, 'Lavoratore.ResidenzaLavoratore', 'Residenza');
  address(w.domicile, 'Lavoratore.DomicilioLavoratore', 'Domicilio');
  address(w.careDomicile, 'Lavoratore.DomicilioCureLavoratore', 'Domicilio per le cure');
}

/**
 * Un comune italiano con ASL e CAP, come quello del datore di lavoro: il comune nel foglio
 * ISTAT_ASL, l'ASL e il CAP del comune. Vale anche per la malattia professionale (D320).
 */
export function checkInailEmployerPlace(
  e: { istatCode?: string | null; asl?: string | null; postalCode?: string | null },
  field: string,
  label: string,
  t: WorkInjuryTables,
  add: IssueSink,
) {
  if (!istatOk(e.istatCode)) return;
  const istat = e.istatCode.trim();
  const codes = t.aslCodes(istat);
  if (!codes.length) {
    add(
      `${field}.CodiceISTAT`,
      `${label}: il codice ISTAT non è fra i comuni dell’INAIL (foglio ISTAT_ASL)`,
    );
    return;
  }
  const asl = e.asl?.trim().toUpperCase() ?? '';
  if (WORK_INJURY_PATTERNS.asl.test(asl) && !codes.includes(asl))
    add(`${field}.ASL`, `${label}: l’ASL del comune è ${codes.join(' o ')}`);
  const cap = e.postalCode?.trim() ?? '';
  if (WORK_INJURY_PATTERNS.postalCode.test(cap) && !t.postalCodes(istat).includes(cap))
    add(`${field}.Cap`, `${label}: il CAP ${cap} non è del comune`);
}

/**
 * I controlli che chiedono le tabelle dell'INAIL, dalle specifiche 2.1 (colonne «Valori ammessi»
 * e «Note/Controlli») e dall'introduzione del file dei comuni: comune della visita fra quelli del
 * foglio ISTAT_ASL; comune di nascita valido alla data di nascita, con il suo codice Belfiore nel
 * codice fiscale (all'estero la nazione); comuni nel foglio COMUNI; ASL e CAP del comune scelto
 * (la coppia ISTAT–CAP è la chiave del foglio dei CAP); nazioni e cittadinanza nella tabella delle
 * nazioni. Solo i codici scritti bene: la forma la controlla `checkWorkInjury`.
 */
export function checkWorkInjuryTables(c: WorkInjuryInput, t: WorkInjuryTables): WorkInjuryIssue[] {
  const issues: WorkInjuryIssue[] = [];
  const add = (field: string, message: string) => issues.push({ field, message });

  if (istatOk(c.visitIstat) && !t.aslCodes(c.visitIstat.trim()).length)
    add(
      'CodiceISTAT',
      'Comune della visita: il codice ISTAT non è fra i comuni dell’INAIL (foglio ISTAT_ASL)',
    );

  checkInailWorkerTables(c.worker, t, add);
  inailPlaceRows(c.event.location, 'Evento.DatiComunali', 'Comune dell’evento', t, add);
  // Datore di lavoro: comune del foglio ISTAT_ASL, ASL e CAP del comune.
  checkInailEmployerPlace(c.employer, 'DatoreLavoro.Domicilio', 'Datore di lavoro', t, add);
  return issues;
}

/**
 * Ciclo del certificato nel programma. Due strade per arrivare all'INAIL:
 * - il servizio di cooperazione applicativa (oggi il simulatore, regola 7): bozza → in invio →
 *   inviato, oppure errore;
 * - il file XML dello schema 2.1, che il medico carica sul sito dell'INAIL con le sue credenziali
 *   («Invio tramite file», manuale V1.05, § 6): bozza → nel file → inviato, con il protocollo che
 *   il sito dell'INAIL gli dà e che il medico riporta.
 * L'INAIL non ha l'annullamento del certificato: una bozza mai inviata si scarta, con il motivo; i
 * dati non si cancellano.
 */
export const WORK_INJURY_STATUSES = [
  'draft',
  'sending',
  'sent',
  'error',
  'file',
  'discarded',
] as const;
export type WorkInjuryStatus = (typeof WORK_INJURY_STATUSES)[number];
export const WORK_INJURY_STATUS_LABELS: Record<WorkInjuryStatus, string> = {
  draft: 'Bozza',
  sending: 'In invio',
  sent: 'Inviato',
  error: 'Errore',
  file: 'Nel file per l’INAIL',
  discarded: 'Scartato',
};

export type WorkInjuryEvent =
  | 'edit'
  | 'start_sending'
  | 'send_succeeded'
  | 'send_failed'
  | 'prepare_file'
  | 'record_protocol'
  | 'reopen'
  | 'discard'
  | 'settle_not_arrived';

export type WorkInjuryErrorKind = 'rejected' | 'unreachable' | 'timeout' | 'auth';

export type WorkInjuryTransition =
  { ok: true; to: WorkInjuryStatus } | { ok: false; reason: string };

export function workInjuryTransition(
  from: WorkInjuryStatus,
  event: WorkInjuryEvent,
  ctx: {
    lastErrorKind?: WorkInjuryErrorKind | null;
    /** L'INAIL ha risposto «Certificato duplicato»: lo aveva già ricevuto (D319). */
    duplicate?: boolean;
  } = {},
): WorkInjuryTransition {
  const ok = (to: WorkInjuryStatus): WorkInjuryTransition => ({ ok: true, to });
  const no = (reason: string): WorkInjuryTransition => ({ ok: false, reason });
  const kind = ctx.lastErrorKind ?? null;
  switch (event) {
    case 'edit':
      if (from === 'draft') return ok('draft');
      if (from === 'file')
        return no('Il certificato è nel file per l’INAIL: riaprilo per cambiarlo');
      if (from === 'error' && (kind === 'rejected' || kind === 'auth')) return ok('draft');
      if (from === 'error')
        return no('Un certificato senza risposta dell’INAIL non si modifica: riprova l’invio');
      return no('Un certificato inviato o scartato non si modifica');
    case 'start_sending':
      if (from === 'draft') return ok('sending');
      if (from === 'error' && (kind === 'unreachable' || kind === 'timeout' || kind === 'auth'))
        return ok('sending');
      if (from === 'error')
        return no('L’INAIL l’ha rifiutato: correggilo prima di inviarlo di nuovo');
      if (from === 'sending') return no('Invio già in corso');
      if (from === 'file')
        return no('Il certificato è nel file per l’INAIL: riaprilo per inviarlo dal programma');
      return no('Questo certificato non si può inviare');
    case 'send_succeeded':
      return from === 'sending' ? ok('sent') : no('Nessun invio in corso');
    case 'send_failed':
      return from === 'sending' ? ok('error') : no('Nessun invio in corso');
    case 'prepare_file':
      if (from === 'draft' || from === 'file') return ok('file');
      if (from === 'error' && kind !== null) return ok('file');
      return no('Il file si prepara da una bozza');
    case 'record_protocol':
      // Il protocollo che il sito dell'INAIL ha dato al file o all'invio rimasto senza risposta; o a
      // un invio senza risposta in tempo, o che l'INAIL dice già ricevuto: la risposta si è persa,
      // il certificato può essere arrivato (D319).
      if (from === 'file' || from === 'sending') return ok('sent');
      if (from === 'error' && (kind === 'timeout' || ctx.duplicate === true)) return ok('sent');
      return no(
        'Il protocollo si segna per un certificato nel file, rimasto in invio o senza risposta dell’INAIL',
      );
    case 'reopen':
      if (from === 'file' || from === 'error') return ok('draft');
      return no('Si riapre un certificato nel file o in errore');
    case 'discard':
      if (from === 'draft' || from === 'error' || from === 'file') return ok('discarded');
      if (from === 'sending') return no('Invio in corso: aspetta la risposta');
      return no('Un certificato inviato non si scarta');
    case 'settle_not_arrived':
      return from === 'sending' ? ok('error') : no('Nessun invio senza risposta da chiudere');
  }
}
