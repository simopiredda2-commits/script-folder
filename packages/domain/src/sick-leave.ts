/**
 * Certificato di malattia telematico (tappa 8). Valori e controlli dalle fonti pubbliche:
 *
 * - Specifiche tecniche per la trasmissione all'INPS dei certificati di malattia (Sistema TS,
 *   versione 3.2, 17/09/2013): tipi `tipoCertificato` (I, C, R), `tipoVisita` (A, D, P),
 *   `agevolazioni` (T, C, I), `ruolo` (S, P), schema del codice diagnosi ICD-9-CM, e i codici di
 *   errore dell'INPS ripetuti qui prima dell'invio (23, 24, 25, 26, 1003, 1004, 1007).
 * - DM 18 aprile 2012, disciplinare tecnico (GU n. 128 del 4/6/2012), che sostituisce quello del
 *   DM 26 febbraio 2010: rettifica «esclusivamente entro il termine del periodo di prognosi»,
 *   annullamento «esclusivamente entro il giorno successivo alla data di rilascio» (3.3 e 3.4,
 *   uguali a quelli del 2010).
 */

export const SICK_LEAVE_TYPES = ['I', 'C', 'R'] as const;
export type SickLeaveType = (typeof SICK_LEAVE_TYPES)[number];
export const SICK_LEAVE_TYPE_LABELS: Record<SickLeaveType, string> = {
  I: 'Inizio',
  C: 'Continuazione',
  R: 'Ricaduta',
};

export const VISIT_TYPES = ['A', 'D', 'P'] as const;
export type VisitType = (typeof VISIT_TYPES)[number];
export const VISIT_TYPE_LABELS: Record<VisitType, string> = {
  A: 'Ambulatoriale',
  D: 'Domiciliare',
  P: 'Pronto soccorso',
};

export const BENEFITS = ['T', 'C', 'I'] as const;
export type Benefit = (typeof BENEFITS)[number];
export const BENEFIT_LABELS: Record<Benefit, string> = {
  T: 'Patologia grave che richiede terapia salvavita',
  C: 'Malattia per la quale è stata riconosciuta la causa di servizio',
  I: 'Stato patologico sotteso o connesso alla situazione di invalidità riconosciuta',
};

export const DOCTOR_ROLES = ['S', 'P'] as const;
export type DoctorRole = (typeof DOCTOR_ROLES)[number];
/** «Opera nel ruolo di»: le parole del fac-simile del DM 18/4/2012 (allegati A e B). */
export const DOCTOR_ROLE_LABELS: Record<DoctorRole, string> = {
  S: 'Medico SSN',
  P: 'Libero professionista',
};

/** Codice diagnosi ICD-9-CM 2007, come nello schema XSD delle specifiche (codiceDiagnosi). */
export const ICD9_DIAGNOSIS_PATTERN = /^(E?[V0-9][0-9]{1,2}|E?[V0-9][0-9]{1,2}[.][0-9]{0,2})$/;

/** Note della diagnosi: al più 200 caratteri (tipo string200 dello schema). */
export const DIAGNOSIS_NOTES_MAX = 200;

/** Età minima dell'intestatario: sotto i 16 anni l'INPS scarta (codice 1007). */
export const MIN_WORKER_AGE = 16;

export interface SickLeaveInput {
  type: SickLeaveType;
  visit: VisitType;
  /** Date AAAA-MM-GG. */
  releaseDate: string;
  startDate: string;
  endDate: string;
  diagnosisCode?: string | null;
  diagnosisNotes?: string | null;
  workedDay?: boolean | null;
}

export interface SickLeaveIssue {
  /** Codice dell'INPS o del SAC che il controllo ripete, oppure il nome del campo. */
  code: string;
  message: string;
}

const DAY = 86_400_000;
const toTime = (iso: string) => Date.parse(`${iso}T12:00:00Z`);
const addDays = (iso: string, n: number) =>
  new Date(toTime(iso) + n * DAY).toISOString().slice(0, 10);

/**
 * Lo stesso giorno n mesi dopo; se quel mese è più corto, il suo ultimo giorno. È la lettura qui
 * scelta di «tre mesi solari successivi al rilascio» (codice 25): da verificare in collaudo.
 */
export function addMonths(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  const target = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}

/** La maggiore età (codice civile, art. 2): per i rappresentanti (D316) e per le DAT (D423). */
export const AGE_OF_MAJORITY = 18;

/** Anni compiuti alla data. */
export function ageAt(birthDate: string, at: string): number {
  const [by, bm, bd] = birthDate.split('-').map(Number) as [number, number, number];
  const [y, m, d] = at.split('-').map(Number) as [number, number, number];
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}

/**
 * I controlli formali dell'INPS ripetuti prima dell'invio: l'errore si vede subito, non dopo uno
 * scarto. Restano dell'INPS le verifiche che richiedono i suoi archivi (codice fiscale e
 * anagrafica, indirizzo, codice ASL).
 */
export function checkSickLeave(
  c: SickLeaveInput,
  ctx: { today: string; workerBirthDate: string },
): SickLeaveIssue[] {
  const issues: SickLeaveIssue[] = [];
  const add = (code: string, message: string) => issues.push({ code, message });
  if (c.releaseDate !== ctx.today && c.releaseDate !== addDays(ctx.today, -1))
    add('26', 'Data di rilascio: deve essere oggi o ieri');
  if (c.startDate > c.releaseDate)
    add('23', 'Data di inizio della malattia: non può essere dopo la data di rilascio');
  if (c.endDate < c.releaseDate)
    add('24', 'Data di fine prognosi: non può essere prima della data di rilascio');
  if (c.endDate > addMonths(c.releaseDate, 3))
    add('25', 'Periodo troppo lungo: oltre i tre mesi solari dopo il rilascio');
  if (c.workedDay) {
    if (c.startDate !== c.releaseDate)
      add('1003', 'Giornata lavorata: la malattia comincia il giorno della visita');
    if (c.endDate <= c.releaseDate)
      add('1004', 'Giornata lavorata: la fine della prognosi va dopo il giorno della visita');
  }
  if (ageAt(ctx.workerBirthDate, c.releaseDate) < MIN_WORKER_AGE)
    add('1007', `Il lavoratore ha meno di ${MIN_WORKER_AGE} anni`);
  const code = c.diagnosisCode?.trim();
  const notes = c.diagnosisNotes?.trim();
  if (!code && !notes) add('diagnosi', 'Diagnosi: serve il codice ICD-9-CM o la descrizione');
  if (code && !ICD9_DIAGNOSIS_PATTERN.test(code))
    add('43', 'Codice diagnosi: non è nel formato ICD-9-CM (es. 487, 487.1, V17.34)');
  if (notes && notes.length > DIAGNOSIS_NOTES_MAX)
    add('diagnosi', `Descrizione della diagnosi: al più ${DIAGNOSIS_NOTES_MAX} caratteri`);
  return issues;
}

/** Rettifica: solo per anticipare la fine, ed entro la fine della prognosi (DM 18/4/2012, 3.3). */
export function canRectify(
  c: { endDate: string },
  newEndDate: string,
  today: string,
): { ok: true } | { ok: false; reason: string } {
  if (today > c.endDate)
    return { ok: false, reason: 'La rettifica è ammessa solo entro la fine della prognosi' };
  if (newEndDate >= c.endDate)
    return { ok: false, reason: 'La rettifica può solo anticipare la data di fine prognosi' };
  return { ok: true };
}

/** Annullamento: entro il giorno successivo alla data di rilascio (DM 18/4/2012, 3.4). */
export function canCancelSickLeave(
  c: { releaseDate: string },
  today: string,
): { ok: true } | { ok: false; reason: string } {
  return today <= addDays(c.releaseDate, 1)
    ? { ok: true }
    : {
        ok: false,
        reason: 'L’annullamento è ammesso solo entro il giorno successivo alla data di rilascio',
      };
}

/**
 * Ciclo del certificato nel programma: bozza → in invio → inviato, oppure errore. Inviato →
 * annullato (entro il giorno dopo il rilascio) o rettificato (entro la fine della prognosi, con un
 * certificato nuovo e un protocollo nuovo). Gli stati sono del prodotto; i tempi sono del DM. Un
 * certificato rimasto «in invio» per un arresto del servizio si chiude con l'esito chiesto
 * all'INPS, come la ricetta (D233).
 *
 * Cartaceo (D325): se la trasmissione non è possibile (servizio non raggiungibile, senza risposta,
 * credenziali rifiutate), il medico rilascia il certificato su carta. La guida dell'INPS lo
 * riconosce valido solo «nell'ipotesi eccezionale in cui il medico non ha potuto redigere il
 * certificato telematico» (guida «Certificazione di malattia e visite mediche di controllo»,
 * settembre 2026, passo 3); per le FAQ dell'INPS «un certificato cartaceo si può correggere solo in
 * modalità cartacea». Dopo, il certificato non si trasmette più: si rettifica su carta (solo per
 * anticipare la fine, come il telematico) o si annulla nel programma.
 */
export const CERTIFICATE_STATUSES = [
  'draft',
  'sending',
  'sent',
  'error',
  'cancelled',
  'rectified',
  'paper',
] as const;
export type CertificateStatus = (typeof CERTIFICATE_STATUSES)[number];

export const CERTIFICATE_STATUS_LABELS: Record<CertificateStatus, string> = {
  draft: 'Bozza',
  sending: 'In invio',
  sent: 'Inviato',
  error: 'Errore',
  cancelled: 'Annullato',
  rectified: 'Rettificato',
  paper: 'Cartaceo',
};

export type CertificateEvent =
  | 'edit'
  | 'start_sending'
  | 'send_succeeded'
  | 'send_failed'
  | 'cancel'
  | 'rectify'
  /**
   * Esito di un invio rimasto senza risposta, segnato dal medico dopo averlo chiesto all'INPS
   * (D233): arrivato, con il protocollo, oppure non arrivato.
   */
  | 'settle_arrived'
  | 'settle_not_arrived'
  /** Rilascio su carta, quando la trasmissione non è possibile (D325). */
  | 'issue_on_paper'
  /** Rettifica su carta di un certificato rilasciato su carta: anticipa la fine (D325). */
  | 'rectify_on_paper';

/** Perché l'ultimo invio non è andato: come per le ricette (rifiuto, rete, tempo, accesso). */
export type CertificateErrorKind = 'rejected' | 'unreachable' | 'timeout' | 'auth';

export type CertificateTransition =
  { ok: true; to: CertificateStatus } | { ok: false; reason: string };

/** Perché un certificato rilasciato su carta non si trasmette più (FAQ dell'INPS, D325). */
export const PAPER_ONLY_ON_PAPER =
  'Un certificato rilasciato su carta non si trasmette più all’INPS: si corregge solo su carta';

export function certificateTransition(
  from: CertificateStatus,
  event: CertificateEvent,
  ctx: {
    lastErrorKind?: CertificateErrorKind | null;
    /**
     * Rilascio su carta dopo un invio rimasto senza risposta: il medico ha chiesto all'INPS e il
     * certificato non è arrivato (D325, come l'esito segnato a mano del D233).
     */
    notArrived?: boolean;
  } = {},
): CertificateTransition {
  const ok = (to: CertificateStatus): CertificateTransition => ({ ok: true, to });
  const no = (reason: string): CertificateTransition => ({ ok: false, reason });
  const kind = ctx.lastErrorKind ?? null;
  switch (event) {
    case 'edit':
      if (from === 'draft') return ok('draft');
      if (from === 'error' && (kind === 'rejected' || kind === 'auth')) return ok('draft');
      if (from === 'error')
        return no('Un certificato senza risposta dell’INPS non si modifica: riprova l’invio');
      if (from === 'paper')
        return no('Un certificato rilasciato su carta non si modifica: si rettifica su carta');
      return no('Un certificato inviato non si modifica: si rettifica o si annulla');
    case 'start_sending':
      if (from === 'draft') return ok('sending');
      if (from === 'error' && (kind === 'unreachable' || kind === 'timeout' || kind === 'auth'))
        return ok('sending');
      if (from === 'error')
        return no('L’INPS l’ha rifiutato: correggilo prima di inviarlo di nuovo');
      if (from === 'sending') return no('Invio già in corso');
      if (from === 'paper') return no(PAPER_ONLY_ON_PAPER);
      return no('Questo certificato non si può inviare');
    case 'send_succeeded':
      return from === 'sending' ? ok('sent') : no('Nessun invio in corso');
    case 'send_failed':
      return from === 'sending' ? ok('error') : no('Nessun invio in corso');
    case 'cancel':
      // Il cartaceo si annulla solo nel programma: all'INPS non è mai arrivato (D325).
      if (from === 'draft' || from === 'error' || from === 'sent' || from === 'paper')
        return ok('cancelled');
      if (from === 'sending') return no('Invio in corso: aspetta la risposta');
      return no('Già annullato o rettificato');
    case 'rectify':
      if (from === 'paper') return no(PAPER_ONLY_ON_PAPER);
      return from === 'sent' ? ok('rectified') : no('Si rettifica solo un certificato inviato');
    case 'settle_arrived':
      return from === 'sending' ? ok('sent') : no('Nessun invio senza risposta da chiudere');
    case 'settle_not_arrived':
      // L'INPS ha detto che non è arrivato: come quando non risponde, si rimanda.
      return from === 'sending' ? ok('error') : no('Nessun invio senza risposta da chiudere');
    case 'issue_on_paper':
      // Su carta solo se la trasmissione non è stata possibile: servizio non raggiungibile,
      // credenziali rifiutate o, dopo averlo chiesto all'INPS, invio senza risposta non arrivato.
      if (from === 'error' && (kind === 'unreachable' || kind === 'auth')) return ok('paper');
      if (from === 'error' && kind === 'timeout')
        return ctx.notArrived
          ? ok('paper')
          : no(
              'L’ultimo invio è rimasto senza risposta: il certificato potrebbe essere arrivato all’INPS. Chiedi all’INPS se è arrivato; se non è arrivato, si rilascia su carta',
            );
      if (from === 'error')
        return no(
          'L’INPS ha risposto e l’ha rifiutato: si corregge e si rimanda. Su carta solo se la trasmissione non è possibile',
        );
      if (from === 'draft')
        return no(
          'Prima si prova l’invio all’INPS: il certificato su carta vale solo se la trasmissione non è possibile',
        );
      if (from === 'sending') return no('Invio in corso: aspetta la risposta');
      if (from === 'sent') return no('Il certificato è già arrivato all’INPS');
      if (from === 'paper') return no('Il certificato è già rilasciato su carta');
      return no('Già annullato o rettificato');
    case 'rectify_on_paper':
      return from === 'paper'
        ? ok('rectified')
        : no('Si rettifica su carta solo un certificato rilasciato su carta');
  }
}

/** Le fonti del certificato su carta, come si citano sulle stampe e nella pagina (D325). */
export const PAPER_CERTIFICATE_SOURCE =
  'guida dell’INPS «Certificazione di malattia e visite mediche di controllo», settembre 2026, passo 3; FAQ dell’INPS sui certificati di malattia telematici';

/**
 * Che cosa fa il lavoratore con il certificato su carta, dalla guida dell'INPS (passo 3: «Il
 * certificato cartaceo va consegnato all'INPS (o inviato con raccomandata R/R) entro due giorni
 * dalla redazione. L'attestato cartaceo deve essere trasmesso al datore di lavoro entro due giorni.
 * Ricorda di comunicare sempre il corretto indirizzo di reperibilità») e dalle FAQ dell'INPS (copia
 * «priva dei dati di diagnosi» all'azienda e, «se assicurato INPS», l'originale all'INPS).
 */
export const PAPER_CERTIFICATE_STEPS = [
  'Il certificato va consegnato all’INPS, o inviato con raccomandata con ricevuta di ritorno, entro due giorni dal rilascio, se il lavoratore è assicurato all’INPS per la malattia.',
  'L’attestato, senza la diagnosi, va trasmesso al datore di lavoro entro due giorni dal rilascio.',
  'Il lavoratore comunica sempre il corretto indirizzo di reperibilità.',
] as const;

/**
 * Il motivo scritto sul certificato che rettifica su carta un certificato su carta: le FAQ
 * dell'INPS dicono che «un certificato cartaceo si può correggere solo in modalità cartacea».
 */
export const PAPER_RECTIFICATION_REASON =
  'Rettifica su carta di un certificato rilasciato su carta: un certificato su carta si corregge solo su carta (FAQ dell’INPS)';

/** Per i dipendenti pubblici, con le parole della guida dell'INPS (passo 3). */
export const PAPER_CERTIFICATE_PUBLIC_SECTOR =
  'Per i lavoratori del settore pubblico, i controlli sulla validità dei certificati di malattia sono a carico delle singole amministrazioni pubbliche interessate.';

/** La circolare dell'INPS sul giorno prima della visita, come si cita negli avvisi. */
export const DAY_BEFORE_VISIT_SOURCE = 'circolare INPS n. 92 del 4/9/2026';

/**
 * Il giorno prima della visita (circolare INPS n. 92 del 4/9/2026). L'INPS riconosce la malattia
 * dal giorno del rilascio del certificato, e anche dal giorno immediatamente precedente se il
 * lavoratore si dichiara ammalato da quel giorno: con la visita domiciliare e, dalla circolare,
 * anche con quella ambulatoriale, purché quel giorno non sia un festivo infrasettimanale, un sabato
 * o una domenica (c'è la continuità assistenziale). Se il lavoratore si dichiara ammalato da più di
 * un giorno prima, lo riconosce dal rilascio. Vale anche per continuazione e ricaduta. Il pronto
 * soccorso la circolare non lo tratta: nessun avviso.
 *
 * È un avviso, non un controllo: la data la dichiara il lavoratore e il riconoscimento lo decide
 * l'INPS. I festivi infrasettimanali non si calcolano: l'avviso li nomina (D325).
 */
export function startDateNotice(c: {
  releaseDate: string;
  startDate: string;
  visit: VisitType;
}): string | null {
  if (c.visit === 'P' || c.startDate >= c.releaseDate) return null;
  const before = addDays(c.releaseDate, -1);
  if (c.startDate < before)
    return `Il lavoratore si dichiara ammalato da più di un giorno prima della visita: l’INPS riconosce la malattia dal giorno del rilascio del certificato (${DAY_BEFORE_VISIT_SOURCE}).`;
  const weekday = new Date(toTime(before)).getUTCDay();
  if (weekday === 6 || weekday === 0)
    return `Il giorno prima della visita è ${weekday === 6 ? 'un sabato' : 'una domenica'}: l’INPS non lo riconosce, perché quel giorno c’è la continuità assistenziale (${DAY_BEFORE_VISIT_SOURCE}).`;
  return `L’INPS riconosce anche il giorno prima della visita, se non è un festivo infrasettimanale (${DAY_BEFORE_VISIT_SOURCE}).`;
}

/** Il giorno dopo, in AAAA-MM-GG: inizio di una continuazione. */
export function nextDay(iso: string): string {
  return addDays(iso, 1);
}

/** Giorni di prognosi, estremi compresi. */
export function prognosisDays(startDate: string, endDate: string): number {
  return Math.round((toTime(endDate) - toTime(startDate)) / DAY) + 1;
}

/** Indirizzo del certificato: residenza o reperibilità (schema XSD, tipo `indirizzo`). */
export interface SickLeaveAddressInput {
  street?: string | null;
  number?: string | null;
  postalCode?: string | null;
  town?: string | null;
  province?: string | null;
  cadastralCode?: string | null;
}

/** Numero civico quando non c'è (specifiche, elemento civico). */
export const NO_HOUSE_NUMBER = 'SNC';

/** Nominativo presso l'abitazione: tipo `cognome` dello schema (2–24 lettere, spazi, apostrofo). */
export const AVAILABILITY_NAME_PATTERN = /^[a-zA-Z ']{2,24}$/;

/**
 * Controlli di forma dell'indirizzo, con i codici d'errore dell'INPS: 421–437 per la residenza,
 * 461–477 per la reperibilità. Formati dallo schema XSD delle specifiche 3.2: via 2–50 caratteri,
 * civico 1–15 (SNC se manca), CAP di 5 cifre, comune fino a 25 caratteri, provincia di 2 lettere,
 * codice catastale una lettera e tre cifre; serve il codice catastale o comune e provincia.
 */
export function checkSickLeaveAddress(
  a: SickLeaveAddressInput,
  kind: 'residenza' | 'reperibilita',
): SickLeaveIssue[] {
  const rep = kind === 'reperibilita';
  const where = rep ? ' (reperibilità)' : '';
  const issues: SickLeaveIssue[] = [];
  const add = (residence: string, availability: string, message: string) =>
    issues.push({ code: rep ? availability : residence, message: `${message}${where}` });
  const street = a.street?.trim() ?? '';
  const town = a.town?.trim() ?? '';
  const province = a.province?.trim() ?? '';
  const cadastral = a.cadastralCode?.trim() ?? '';
  const number = a.number?.trim() ?? '';
  if (street.length < 2 || street.length > 50) add('421', '461', 'Via: da 2 a 50 caratteri');
  if (number.length > 15) add('422', '462', 'Numero civico: al più 15 caratteri (SNC se manca)');
  if (cadastral && !/^[A-Za-z][0-9]{3}$/.test(cadastral))
    add('434', '474', 'Codice catastale del comune: una lettera e tre cifre, per esempio H501');
  if (!cadastral && (!town || !province))
    add('433', '473', 'Serve il comune con la provincia, oppure il codice catastale');
  if (town.length > 25) add('431', '471', 'Comune: al più 25 caratteri');
  if (province && !/^[A-Za-z]{2}$/.test(province))
    add('436', '476', 'Provincia: due lettere (EE per l’estero)');
  if (!/^[0-9]{5}$/.test(a.postalCode?.trim() ?? '')) add('437', '477', 'CAP: cinque cifre');
  return issues;
}
