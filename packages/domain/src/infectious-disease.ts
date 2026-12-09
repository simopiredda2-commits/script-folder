import { hasInvalidXmlCharacter, type IssueSink, type WorkInjuryIssue } from './work-injury';

/**
 * Segnalazione di malattia infettiva all'Azienda sanitaria (D426). Il medico che, nell'esercizio
 * delle sue funzioni, rileva un caso di malattia infettiva, diffusiva o sospetta di esserlo, lo
 * segnala alla struttura preposta dell'Azienda sanitaria competente per territorio, previa
 * informativa all'interessato sul modello dell'allegato C (DM 7 marzo 2022, sistema PREMAL, art. 4,
 * c. 1 e 3): il caso sospetto entro 12 ore per le malattie che generano allerta, entro 48 per le
 * altre (art. 5, c. 1). L'obbligo vale anche per le malattie fuori dall'allegato A che, per il
 * quadro clinico o per le caratteristiche epidemiologiche, si presentano in modo inusuale (art. 4,
 * c. 2).
 *
 * L'obbligo è nazionale e la segnalazione sta nel nucleo; il nome del servizio dell'ASL a cui si
 * manda viene dal pacchetto della regione. Il programma prepara la segnalazione con i dati
 * dell'allegato B (§ 4.1, set di base) che il medico conosce, e l'informativa da dare al paziente;
 * poi registra quando, come e a chi il medico l'ha mandata. L'invio, con le misure di sicurezza
 * dell'art. 4, c. 4, resta del medico. Sono controlli di forma: la diagnosi, la classificazione del
 * caso e, per una malattia fuori elenco, se genera allerta li sceglie il medico (regola 3).
 */

/** Classificazione del caso (art. 4, c. 5: decisione 2018/945/UE). */
export const INFECTIOUS_CASE_CLASSES = ['possibile', 'probabile', 'confermato'] as const;
export type InfectiousCaseClass = (typeof INFECTIOUS_CASE_CLASSES)[number];
export const INFECTIOUS_CASE_CLASS_LABELS: Record<InfectiousCaseClass, string> = {
  possibile: 'Possibile',
  probabile: 'Probabile',
  confermato: 'Confermato',
};

/**
 * Come il medico ha mandato la segnalazione. Il decreto chiede misure che assicurino riservatezza,
 * integrità e certezza del destinatario (art. 4, c. 4), non un mezzo: lo sceglie il medico, con le
 * indicazioni della sua ASL.
 */
export const INFECTIOUS_SENDING_MEANS = [
  'pec',
  'portale',
  'fax',
  'email',
  'telefono',
  'mano',
  'altro',
] as const;
export type InfectiousSendingMeans = (typeof INFECTIOUS_SENDING_MEANS)[number];
export const INFECTIOUS_SENDING_MEANS_LABELS: Record<InfectiousSendingMeans, string> = {
  pec: 'Posta elettronica certificata',
  portale: 'Portale o servizio della Regione o dell’ASL',
  fax: 'Fax',
  email: 'Posta elettronica',
  telefono: 'Telefono',
  mano: 'Consegna a mano',
  altro: 'Altro',
};

/** Ore entro cui il medico segnala il caso sospetto (art. 5, c. 1). */
export const INFECTIOUS_ALERT_HOURS = 12;
export const INFECTIOUS_OTHER_HOURS = 48;

/** Il ruolo del medico che segnala, nella sezione del medico (allegato B, § 4.1). */
export const INFECTIOUS_DOCTOR_ROLE = 'Medico di medicina generale';

/** La malattia: dall'elenco dell'allegato A, o fuori elenco (art. 4, c. 2). */
export interface InfectiousDiseaseChoice {
  listed: boolean;
  /** Il codice PREMAL della riga dell'elenco; null fuori elenco. */
  premalCode: string | null;
  /** I codici ICD-9-CM come li stampa il decreto; null fuori elenco. */
  icd9: string | null;
  /** Il nome: quello del decreto, o quello che scrive il medico. */
  name: string;
  /**
   * Genera allerta (art. 1, c. 1, lett. b): dall'elenco per le malattie dell'allegato A; fuori
   * elenco lo sceglie il medico, e finché non sceglie resta null.
   */
  alert: boolean | null;
}

/** Il paziente, come lo chiede l'allegato B (§ 4.1, dati anagrafici); proposto dalla cartella. */
export interface InfectiousDiseasePatient {
  lastName: string | null;
  firstName: string | null;
  sex: 'M' | 'F' | null;
  birthDate: string | null;
  birthPlace: string | null;
  fiscalCode: string | null;
  /** Codice identificativo personale per gli stranieri senza codice fiscale (STP, ENI, TEAM). */
  otherId: string | null;
  citizenship: string | null;
  occupation: string | null;
  /** Indirizzo e comune di residenza, con l'ASL di appartenenza. */
  residence: string | null;
  residenceAsl: string | null;
  /** Domicilio, se diverso dalla residenza, con la sua ASL. */
  domicile: string | null;
  domicileAsl: string | null;
  phone: string | null;
}

/** Il ricovero ospedaliero (allegato B, § 4.1, dati sanitari). */
export interface InfectiousDiseaseHospital {
  admitted: boolean | null;
  facility: string | null;
  ward: string | null;
  reason: string | null;
  admittedOn: string | null;
  dischargedOn: string | null;
}

/**
 * L'informativa all'interessato, prima della segnalazione (art. 4, c. 3), sul modello
 * dell'allegato C: data e a chi, o perché non è stata data. Titolare, responsabile della
 * protezione dei dati e contatti sono quelli che il modello lascia da scrivere.
 */
export interface InfectiousDiseaseNotice {
  given: boolean | null;
  on: string | null;
  /** A chi: al paziente, o a chi lo rappresenta (genitore, tutore…). */
  to: string | null;
  reasonNot: string | null;
  controller: string | null;
  dpo: string | null;
  dpoEmail: string | null;
  contacts: string | null;
}

export interface InfectiousDiseaseInput {
  disease: InfectiousDiseaseChoice | null;
  caseClass: InfectiousCaseClass | null;
  /** Quando il medico ha rilevato il caso, come istante ISO: da qui corre il termine. */
  detectedAt: string | null;
  /** Il caso fa parte di un focolaio epidemico: sì, no o non noto (null). */
  outbreak: boolean | null;
  patient: InfectiousDiseasePatient;
  symptomsOnset: string | null;
  symptomsPlace: string | null;
  diagnosisDate: string | null;
  hospital: InfectiousDiseaseHospital;
  /** Le informazioni per la classificazione del caso (allegato B, § 4.1). */
  clinicalInfo: string | null;
  epidemiologicalInfo: string | null;
  laboratory: { kind: string | null; sampleDate: string | null; detail: string | null };
  notes: string | null;
  notice: InfectiousDiseaseNotice;
  doctor: {
    lastName: string;
    firstName: string;
    role: string;
    phone: string | null;
    fax: string | null;
    email: string | null;
  };
}

/** Lunghezza dei testi liberi: un limite contro i testi incollati per errore. */
export const INFECTIOUS_TEXT_MAX = 2000;
/** Il codice PREMAL di una malattia dell'elenco (le cifre ICD-9-CM, con CH, ZI o ZC). */
export const INFECTIOUS_PREMAL_CODE = /^\d{3,5}(?:CH|ZI|ZC)?$/;

const blank = (s: string | null | undefined) => !s || !s.trim();
const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const MIN_DATE = '1900-01-01';
/** Un minuto di tolleranza sull'ora «adesso»: l'orologio della postazione e quello del servizio. */
const CLOCK_SLACK_MS = 60_000;

function checkText(value: string | null | undefined, field: string, label: string, add: IssueSink) {
  if (!value) return;
  if (value.trim().length > INFECTIOUS_TEXT_MAX)
    add(field, `${label}: al più ${INFECTIOUS_TEXT_MAX} caratteri`);
  if (hasInvalidXmlCharacter(value)) add(field, `${label}: contiene un carattere non ammesso`);
}

/** Il giorno esiste: Date.parse accetta il 30 febbraio e lo sposta al 2 marzo. */
function realDay(value: string): boolean {
  const ms = Date.parse(`${value}T12:00:00Z`);
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}

/** Una data facoltativa: valida, non prima del 1900 e non dopo oggi. */
function checkDay(
  value: string | null | undefined,
  field: string,
  label: string,
  today: string,
  add: IssueSink,
): boolean {
  if (blank(value)) return false;
  if (!isoDate.test(value!) || !realDay(value!)) {
    add(field, `${label}: data non valida`);
    return false;
  }
  if (value! < MIN_DATE) {
    add(field, `${label}: non prima del 01/01/1900`);
    return false;
  }
  if (value! > today) {
    add(field, `${label}: non dopo oggi`);
    return false;
  }
  return true;
}

/** Un istante ISO, con la data e l'ora: NaN se non è valido. */
export function instantOf(value: string | null | undefined): number {
  if (blank(value) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value!)) return Number.NaN;
  return Date.parse(value!);
}

/** Il giorno di Roma di un istante (AAAA-MM-GG). */
export function romeDay(at: Date | number): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(at);
}

const ROME_DATE_TIME = new Intl.DateTimeFormat('it-IT', {
  timeZone: 'Europe/Rome',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

/** Data e ora di Roma di un istante, per le pagine e la stampa: «09/12/2026, 08:30». */
export function romeDateTime(at: string | Date | number): string {
  const ms = typeof at === 'string' ? instantOf(at) : +at;
  return Number.isNaN(ms) ? '' : ROME_DATE_TIME.format(ms);
}

const ROME_PARTS = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Rome',
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

/** L'ora di Roma di un istante, nelle sue parti. */
function romeParts(ms: number) {
  const p = Object.fromEntries(ROME_PARTS.formatToParts(ms).map((x) => [x.type, Number(x.value)]));
  return { y: p.year!, mo: p.month!, d: p.day!, h: p.hour!, mi: p.minute!, s: p.second! };
}

const two = (n: number) => String(n).padStart(2, '0');

/**
 * Il valore di un campo data e ora della pagina (AAAA-MM-GGThh:mm) con l'ora di Roma di un istante,
 * qualunque sia il fuso del computer: la pagina mostra le ore come le stampa la scheda.
 */
export function romeInput(at: string | Date | number | null | undefined): string {
  if (at === null || at === undefined) return '';
  const ms = typeof at === 'string' ? instantOf(at) : +at;
  if (Number.isNaN(ms)) return '';
  const p = romeParts(ms);
  return `${p.y}-${two(p.mo)}-${two(p.d)}T${two(p.h)}:${two(p.mi)}`;
}

/**
 * L'istante ISO di un campo data e ora scritto con l'ora di Roma; null se il valore non è una data
 * e un'ora vere. Nell'ora che il passaggio all'ora legale salta vale l'ora dopo il salto; nell'ora
 * che il ritorno all'ora solare ripete, la seconda volta.
 */
export function instantOfRomeInput(value: string | null | undefined): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value?.trim() ?? '');
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number) as [number, number, number, number, number];
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  const check = new Date(wall);
  if (check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d || h > 23 || mi > 59) return null;
  const offset = (ms: number) => {
    const p = romeParts(ms);
    return Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - Math.floor(ms / 1000) * 1000;
  };
  const first = wall - offset(wall);
  return new Date(wall - offset(first)).toISOString();
}

export interface InfectiousCheck {
  /** Da correggere prima di registrare l'invio. */
  problems: WorkInjuryIssue[];
  /** Da guardare: la segnalazione si può mandare lo stesso. */
  warnings: WorkInjuryIssue[];
}

/**
 * I controlli di forma della segnalazione: la malattia, la classificazione del caso, quando è
 * stato rilevato, chi è il paziente e chi lo segnala, l'informativa (art. 4, c. 3 e 5; allegato B,
 * § 4.1). Gli altri dati dell'allegato B servono all'indagine dell'ASL: se mancano è un avviso.
 */
export function checkInfectiousDisease(
  c: InfectiousDiseaseInput,
  ctx: { now: Date },
): InfectiousCheck {
  const problems: WorkInjuryIssue[] = [];
  const warnings: WorkInjuryIssue[] = [];
  const add: IssueSink = (field, message) => problems.push({ field, message });
  const warn: IssueSink = (field, message) => warnings.push({ field, message });
  const today = romeDay(ctx.now);

  const d = c.disease;
  if (!d || blank(d.name)) add('malattia', 'Manca la malattia');
  else if (d.listed) {
    if (!d.premalCode || !INFECTIOUS_PREMAL_CODE.test(d.premalCode))
      add('malattia', 'Malattia dell’elenco senza il codice PREMAL: sceglierla di nuovo');
    if (d.alert === null)
      add('malattia', 'Malattia dell’elenco senza l’allerta: sceglierla di nuovo');
  } else {
    checkText(d.name, 'malattia', 'Malattia', add);
    if (d.alert === null)
      add(
        'allerta',
        'Malattia fuori elenco: scegliere se genera allerta (art. 1, c. 1, lett. b): da questo dipende il termine di 12 o 48 ore',
      );
  }

  if (!c.caseClass || !(INFECTIOUS_CASE_CLASSES as readonly string[]).includes(c.caseClass))
    add('classificazione', 'Manca la classificazione del caso: possibile, probabile o confermato');

  const detected = instantOf(c.detectedAt);
  if (blank(c.detectedAt)) add('rilevato', 'Manca quando è stato rilevato il caso');
  else if (Number.isNaN(detected)) add('rilevato', 'Rilevato il: data e ora non valide');
  else if (detected > ctx.now.getTime() + CLOCK_SLACK_MS)
    add('rilevato', 'Rilevato il: non dopo adesso');
  else if (romeDay(detected) < MIN_DATE) add('rilevato', 'Rilevato il: non prima del 01/01/1900');

  const p = c.patient;
  if (blank(p.lastName)) add('paziente.cognome', 'Paziente: manca il cognome');
  if (blank(p.firstName)) add('paziente.nome', 'Paziente: manca il nome');
  if (p.sex !== 'M' && p.sex !== 'F') add('paziente.sesso', 'Paziente: manca il sesso');
  if (blank(p.birthDate)) add('paziente.nascita', 'Paziente: manca la data di nascita');
  else checkDay(p.birthDate, 'paziente.nascita', 'Paziente, data di nascita', today, add);
  if (blank(p.fiscalCode) && blank(p.otherId))
    warn(
      'paziente.codice',
      'Paziente: manca il codice fiscale o, per uno straniero, un codice identificativo (STP, ENI, TEAM)',
    );
  if (blank(p.residence) && blank(p.domicile))
    warn('paziente.residenza', 'Paziente: mancano la residenza e il domicilio');
  if (blank(p.phone))
    warn(
      'paziente.telefono',
      'Paziente: manca il recapito telefonico, che serve all’indagine dell’ASL',
    );
  for (const [key, label] of [
    ['birthPlace', 'luogo di nascita'],
    ['fiscalCode', 'codice fiscale'],
    ['otherId', 'codice identificativo'],
    ['citizenship', 'cittadinanza'],
    ['occupation', 'professione'],
    ['residence', 'residenza'],
    ['residenceAsl', 'ASL di residenza'],
    ['domicile', 'domicilio'],
    ['domicileAsl', 'ASL di domicilio'],
    ['phone', 'recapito telefonico'],
  ] as const)
    checkText(p[key], `paziente.${key}`, `Paziente, ${label}`, add);

  checkDay(c.symptomsOnset, 'sintomi', 'Inizio dei sintomi', today, add);
  checkText(c.symptomsPlace, 'sintomiComune', 'Comune di inizio dei sintomi', add);
  checkDay(c.diagnosisDate, 'diagnosi', 'Data della diagnosi', today, add);

  const h = c.hospital;
  const from = checkDay(h.admittedOn, 'ricovero.dal', 'Ricovero, data', today, add);
  const to = checkDay(h.dischargedOn, 'ricovero.al', 'Dimissione, data', today, add);
  if (from && to && h.dischargedOn! < h.admittedOn!)
    add('ricovero.al', 'Dimissione: non prima del ricovero');
  if (h.admitted !== true && (!blank(h.facility) || !blank(h.admittedOn)))
    add('ricovero', 'Ricovero: i dati del ricovero ci sono, ma non è segnato «ricoverato»');
  for (const [key, label] of [
    ['facility', 'struttura'],
    ['ward', 'reparto'],
    ['reason', 'motivo'],
  ] as const)
    checkText(h[key], `ricovero.${key}`, `Ricovero, ${label}`, add);

  checkText(c.clinicalInfo, 'clinica', 'Informazioni cliniche', add);
  checkText(c.epidemiologicalInfo, 'epidemiologia', 'Informazioni epidemiologiche', add);
  checkText(c.laboratory.kind, 'laboratorio.tipo', 'Laboratorio', add);
  checkDay(c.laboratory.sampleDate, 'laboratorio.prelievo', 'Data del prelievo', today, add);
  checkText(c.laboratory.detail, 'laboratorio.dettaglio', 'Esiti di laboratorio', add);
  checkText(c.notes, 'note', 'Note', add);

  const n = c.notice;
  if (n.given === null)
    add(
      'informativa',
      'Manca l’informativa al paziente: la segnalazione si fa dopo l’informativa (art. 4, c. 3), o si scrive perché non è stata data',
    );
  else if (n.given) {
    if (blank(n.on)) add('informativa.il', 'Informativa: manca la data');
    else checkDay(n.on, 'informativa.il', 'Informativa, data', today, add);
  } else if (blank(n.reasonNot))
    add('informativa.motivo', 'Informativa non data: scrivere il motivo');
  for (const [key, label] of [
    ['to', 'a chi'],
    ['reasonNot', 'motivo'],
    ['controller', 'titolare del trattamento'],
    ['dpo', 'responsabile della protezione dei dati'],
    ['dpoEmail', 'posta elettronica del responsabile'],
    ['contacts', 'contatti'],
  ] as const)
    checkText(n[key], `informativa.${key}`, `Informativa, ${label}`, add);

  if (blank(c.doctor.lastName) || blank(c.doctor.firstName))
    add('medico', 'Medico: mancano il cognome e il nome nel profilo');
  if (blank(c.doctor.phone))
    warn('medico.telefono', 'Medico: manca il telefono, per essere richiamati dall’ASL');
  return { problems, warnings };
}

/** Le ore del termine: 12 con l'allerta, 48 senza; null finché l'allerta non è scelta. */
export function infectiousDeadlineHours(alert: boolean | null | undefined): number | null {
  return alert === true ? INFECTIOUS_ALERT_HOURS : alert === false ? INFECTIOUS_OTHER_HOURS : null;
}

/**
 * Il termine della segnalazione: rilevato il caso, più 12 o 48 ore (art. 5, c. 1). Null se manca
 * quando è stato rilevato o se l'allerta non è scelta.
 */
export function infectiousDeadline(
  detectedAt: string | null | undefined,
  alert: boolean | null | undefined,
): { hours: number | null; by: string | null } {
  const hours = infectiousDeadlineHours(alert);
  const at = instantOf(detectedAt);
  return {
    hours,
    by: hours === null || Number.isNaN(at) ? null : new Date(at + hours * 3_600_000).toISOString(),
  };
}

/** A che punto è il termine adesso, o all'invio: in tempo, scaduto, da stabilire. */
export function infectiousDeadlineState(
  deadline: { by: string | null },
  at: Date,
): 'in_time' | 'late' | 'unknown' {
  if (!deadline.by) return 'unknown';
  return at.getTime() > Date.parse(deadline.by) ? 'late' : 'in_time';
}

/**
 * Ciclo della segnalazione nel programma: bozza; inviata quando il medico registra quando, come e a
 * chi l'ha mandata; una bozza mai inviata si scarta con il motivo. Una segnalazione inviata non si
 * cambia: le informazioni nuove le raccoglie l'ASL con l'indagine (art. 4, c. 7).
 */
export const INFECTIOUS_DISEASE_STATUSES = ['draft', 'sent', 'discarded'] as const;
export type InfectiousDiseaseStatus = (typeof INFECTIOUS_DISEASE_STATUSES)[number];
export const INFECTIOUS_DISEASE_STATUS_LABELS: Record<InfectiousDiseaseStatus, string> = {
  draft: 'Bozza',
  sent: 'Inviata',
  discarded: 'Scartata',
};

export type InfectiousDiseaseEvent = 'edit' | 'record_sending' | 'discard';

export type InfectiousDiseaseTransition =
  { ok: true; to: InfectiousDiseaseStatus } | { ok: false; reason: string };

export function infectiousDiseaseTransition(
  from: InfectiousDiseaseStatus,
  event: InfectiousDiseaseEvent,
): InfectiousDiseaseTransition {
  const ok = (to: InfectiousDiseaseStatus): InfectiousDiseaseTransition => ({ ok: true, to });
  const no = (reason: string): InfectiousDiseaseTransition => ({ ok: false, reason });
  switch (event) {
    case 'edit':
      return from === 'draft'
        ? ok('draft')
        : no('Una segnalazione inviata o scartata non si modifica');
    case 'record_sending':
      return from === 'draft' ? ok('sent') : no('L’invio si registra su una bozza');
    case 'discard':
      return from === 'draft' ? ok('discarded') : no('Una segnalazione inviata non si scarta');
  }
}
