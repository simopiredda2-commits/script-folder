import { checkFiscalCode } from './codice-fiscale';
import { hasInvalidXmlCharacter, type IssueSink, type WorkInjuryIssue } from './work-injury';

/**
 * Certificato medico mod. SS3 dell'INPS (D428): il certificato che accompagna la domanda di
 * invalidità o di inabilità in ambito previdenziale (assegno ordinario di invalidità, pensione di
 * inabilità). Dal 1° luglio 2012 il medico certificatore lo compila e lo invia con il servizio
 * online dell'INPS (circolare n. 91 del 2/7/2012), oggi con il servizio «NuovoCertSS3» (scheda
 * dell'INPS pubblicata l'1/6/2026, manuale del 22/10/2026). Il medico consegna al paziente la stampa del
 * certificato con l'attestato e il numero; il paziente presenta la domanda entro 90 giorni dal
 * rilascio del certificato, che altrimenti scade, riportando il numero.
 *
 * Il programma prepara la scheda con i dati nell'ordine del servizio, la controlla e registra il
 * numero che l'INPS dà all'invio. L'invio resta del medico, nel servizio dell'INPS. Sono controlli
 * di forma: anamnesi, obiettività, terapia e diagnosi le scrive il medico (regola 3).
 */

/** Il certificato vale 90 giorni dal rilascio: entro questi il paziente presenta la domanda. */
export const SS3_VALIDITY_DAYS = 90;

export interface Ss3IdentityDocument {
  /** Come lo chiama il menu del servizio (per esempio carta d'identità). */
  kind: string | null;
  number: string | null;
  issuedBy: string | null;
  issuedOn: string | null;
}

export interface Ss3Patient {
  lastName: string | null;
  firstName: string | null;
  fiscalCode: string | null;
  /** M o F: il servizio lo prende dall'archivio dell'INPS, la scheda lo riporta. */
  sex: 'M' | 'F' | null;
  birthDate: string | null;
  /** Il comune di nascita, o lo Stato estero. */
  birthPlace: string | null;
  document: Ss3IdentityDocument;
}

/** I dati del certificato, con le parole del servizio dell'INPS e del modello SS3 (AP42). */
export const SS3_TEXTS = [
  ['workHistory', 'Anamnesi lavorativa pregressa e occupazione attuale'],
  ['medicalHistory', 'Anamnesi remota e prossima (in particolare evidenza ricoveri ospedalieri)'],
  ['examination', 'Obiettività'],
  ['therapy', 'Terapia'],
  ['diagnosis', 'Diagnosi'],
] as const;
export type Ss3TextKey = (typeof SS3_TEXTS)[number][0];

export interface Ss3CertificateInput {
  patient: Ss3Patient;
  workHistory: string | null;
  medicalHistory: string | null;
  examination: string | null;
  therapy: string | null;
  diagnosis: string | null;
  doctor: {
    lastName: string | null;
    firstName: string | null;
    /** Il numero di iscrizione all'ordine provinciale dei medici (modello SS3, obbligatorio). */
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
  name: string,
  add: IssueSink,
): boolean {
  if (blank(value)) {
    add(field, `Manca la ${name.charAt(0).toLowerCase()}${name.slice(1)}`);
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

/** Il giorno entro cui il paziente presenta la domanda: 90 giorni dopo la data del certificato. */
export function ss3Deadline(certificateDay: string): string {
  const ms = Date.parse(`${certificateDay}T12:00:00Z`) + SS3_VALIDITY_DAYS * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

export interface Ss3Check {
  /** Da correggere: il servizio dell'INPS non lascia proseguire. */
  problems: WorkInjuryIssue[];
  /** Da guardare: il certificato si può mandare lo stesso. */
  warnings: WorkInjuryIssue[];
}

/**
 * I controlli di forma del certificato, con i campi obbligatori del modello SS3 (AP42, gli
 * asterischi) e del servizio dell'INPS: il paziente, il documento di riconoscimento, i cinque
 * campi del certificato, il luogo, la data e il medico con il numero di iscrizione all'ordine. Il
 * telefono, obbligatorio sul modello di carta, il servizio online non lo chiede.
 */
export function checkSs3Certificate(c: Ss3CertificateInput, ctx: { today: string }): Ss3Check {
  const problems: WorkInjuryIssue[] = [];
  const warnings: WorkInjuryIssue[] = [];
  const add: IssueSink = (field, message) => problems.push({ field, message });
  const { today } = ctx;

  const d = c.doctor;
  const dayOk = checkDay(d.date, 'medico.data', 'Data del certificato', add);
  if (dayOk && d.date! > today) add('medico.data', 'Data del certificato: non dopo oggi');
  const day = dayOk ? d.date! : today;

  const p = c.patient;
  if (blank(p.lastName)) add('paziente.cognome', 'Paziente: manca il cognome');
  if (blank(p.firstName)) add('paziente.nome', 'Paziente: manca il nome');
  if (blank(p.fiscalCode)) add('paziente.codiceFiscale', 'Paziente: manca il codice fiscale');
  else if (!checkFiscalCode(p.fiscalCode!).valid)
    add('paziente.codiceFiscale', 'Paziente: codice fiscale non valido');
  if (p.sex !== null && p.sex !== 'M' && p.sex !== 'F')
    add('paziente.sesso', 'Paziente: il sesso è M o F');
  const birthOk = checkDay(p.birthDate, 'paziente.nascita', 'Data di nascita', add);
  if (birthOk && p.birthDate! > day)
    add('paziente.nascita', 'Data di nascita: non dopo la data del certificato');

  const doc = p.document;
  if (blank(doc.kind)) add('documento.tipo', 'Documento di riconoscimento: manca il tipo');
  if (blank(doc.number)) add('documento.numero', 'Documento di riconoscimento: manca il numero');
  if (blank(doc.issuedBy))
    add('documento.rilasciatoDa', 'Documento di riconoscimento: manca chi l’ha rilasciato');
  const issuedOk = checkDay(doc.issuedOn, 'documento.data', 'Data di rilascio del documento', add);
  if (issuedOk && doc.issuedOn! > today)
    add('documento.data', 'Data di rilascio del documento: non dopo oggi');
  if (issuedOk && birthOk && doc.issuedOn! < p.birthDate!)
    add('documento.data', 'Data di rilascio del documento: non prima della nascita');

  for (const [key, label] of SS3_TEXTS) {
    const v = c[key];
    if (blank(v)) add(key, `Manca il campo «${label}»`);
    else if (hasInvalidXmlCharacter(v!)) add(key, `${label}: contiene un carattere non ammesso`);
  }

  if (blank(d.lastName)) add('medico.cognome', 'Medico: manca il cognome');
  if (blank(d.firstName)) add('medico.nome', 'Medico: manca il nome');
  if (blank(d.orderNumber))
    add('medico.iscrizione', 'Medico: manca il numero di iscrizione all’ordine');
  if (blank(d.place)) add('medico.luogo', 'Manca il luogo del certificato');
  return { problems, warnings };
}

export const SS3_CERTIFICATE_STATUSES = ['draft', 'sent', 'discarded'] as const;
export type Ss3CertificateStatus = (typeof SS3_CERTIFICATE_STATUSES)[number];
export const SS3_CERTIFICATE_STATUS_LABELS: Record<Ss3CertificateStatus, string> = {
  draft: 'Da inviare',
  sent: 'Inviato all’INPS',
  discarded: 'Scartato',
};

export type Ss3CertificateEvent = 'edit' | 'record_sending' | 'discard';
export type Ss3CertificateTransition =
  { ok: true; to: Ss3CertificateStatus } | { ok: false; reason: string };

/**
 * Bozza: si modifica, si registra l'invio, si scarta. Inviato: niente più, perché nel servizio
 * dell'INPS un certificato inviato non si modifica (manuale). Scartato: niente più.
 */
export function ss3CertificateTransition(
  from: Ss3CertificateStatus,
  event: Ss3CertificateEvent,
): Ss3CertificateTransition {
  if (from === 'draft') {
    if (event === 'edit') return { ok: true, to: 'draft' };
    if (event === 'record_sending') return { ok: true, to: 'sent' };
    return { ok: true, to: 'discarded' };
  }
  if (from === 'sent')
    return {
      ok: false,
      reason: 'Certificato già inviato all’INPS: nel servizio non si modifica più, e qui nemmeno',
    };
  return { ok: false, reason: 'Certificato scartato: non si modifica' };
}
