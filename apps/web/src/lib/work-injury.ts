import {
  INAIL_ITALY,
  type InailMunicipality,
  type WorkInjuryAddress,
  type WorkInjuryInput,
  type WorkInjuryPhone,
  type WorkInjuryPlace,
  type WorkInjuryStatus,
  type WorkInjuryType,
} from '@mmg/domain/work-injury';

/**
 * Certificato di infortunio all'INAIL (D318): i tipi della risposta del servizio e le funzioni
 * che preparano il modulo. Il contenuto ha la forma del dominio (`WorkInjuryInput`) senza il medico,
 * che il servizio prende dal profilo.
 */

/** Il certificato come lo scrive la pagina: il dominio senza identificativo, tipo, visita e medico. */
export type WorkInjuryContent = Omit<
  WorkInjuryInput,
  'identifier' | 'type' | 'visitDate' | 'doctor'
>;

export interface WorkInjury {
  id: string;
  pazienteId: string;
  medicoId: string;
  stato: WorkInjuryStatus;
  etichettaStato: string;
  identificativo: string;
  tipo: WorkInjuryType;
  etichettaTipo: string;
  dataVisita: string;
  termine: { il: string; stato: 'in_time' | 'last_day' | 'late' | null };
  giorniPrognosi: number | null;
  certificato: WorkInjuryContent;
  medico: WorkInjuryInput['doctor'];
  primoId: string | null;
  fileId: string | null;
  protocollo: string | null;
  inviatoIl: string | null;
  scarto: { il: string; motivo: string | null } | null;
  modificabile: boolean;
  riapribile: boolean;
  scartabile: boolean;
  protocolloDaSegnare: boolean;
  continuabile: boolean;
  /** Si può mandare all'INAIL dal programma (D319). */
  inviabile: boolean;
  /** «In invio» da più di 15 minuti senza risposta: l'esito lo segna il medico. */
  invioInterrotto: boolean;
  invio: WorkInjurySending;
}

/** Un errore o un avviso dell'INAIL, in chiaro con la codifica ufficiale (D319). */
export interface InailMessage {
  code: string;
  kind: 'E' | 'W' | null;
  text: string;
}

/** Com'è andato l'invio dal programma, o l'ultimo non riuscito (D319). */
export interface WorkInjurySending {
  /** Come il certificato è arrivato all'INAIL: con il file o dal programma. */
  canale: 'file' | 'servizio' | null;
  idInail: string | null;
  sede: string | null;
  partitoIl: string | null;
  tipoErrore: 'rejected' | 'unreachable' | 'timeout' | 'auth' | null;
  messaggio: string | null;
  errori: InailMessage[];
  avvisi: InailMessage[];
  /** L'INAIL ha risposto «Certificato duplicato»: lo aveva già ricevuto. */
  giaRicevuto: boolean;
}

/** La sessione dell'INAIL del medico, senza voucher né token (D319). */
export interface InailSessionView {
  configurato: boolean;
  ambiente: 'simulator' | 'test' | 'production' | null;
  attiva: boolean;
  scade: string | null;
  profili: { valore: string; etichetta: string }[];
  profilo: string | null;
}

/** Dopo una risposta persa, il nuovo invio torna «Certificato duplicato»: era arrivato. */
export const ALREADY_RECEIVED_HINT =
  'L’INAIL ha già questo certificato: il primo invio era arrivato. Segna il protocollo che vedi sul sito dell’INAIL.';

/** Che cosa fare dopo un invio non riuscito, detto al medico. */
export const SEND_ERROR_HINTS: Record<NonNullable<WorkInjurySending['tipoErrore']>, string> = {
  rejected: 'L’INAIL ha rifiutato il certificato: correggilo e rimandalo.',
  unreachable: 'L’INAIL non è raggiungibile: riprova più tardi, il certificato è pronto.',
  timeout:
    'L’INAIL non ha risposto in tempo: il certificato può essere arrivato. Se sul sito dell’INAIL lo vedi, segna il protocollo; se no, rimandalo.',
  auth: 'La sessione con l’INAIL si è chiusa: riaprila e rimanda il certificato.',
};

export interface WorkInjuryIssue {
  field: string;
  message: string;
}

/** Il termine in parole: le 24 del giorno dopo la visita (art. 53 del DPR 1124/1965). */
export const DEADLINE_LABELS = {
  in_time: 'In tempo',
  last_day: 'Ultimo giorno',
  late: 'Termine passato',
} as const;

/** Un comune delle tabelle dell'INAIL, come lo restituisce il servizio. */
export type InailTown = InailMunicipality;

export interface InailNation {
  code: string;
  nation: string;
  citizenship: string | null;
}

/** I dati di un comune: i suoi nomi nei periodi, le ASL e i CAP con la sede dell'INAIL. */
export interface InailTownCodes {
  periodi: InailTown[];
  asl: { code: string; name: string | null }[];
  cap: { postalCode: string; branchCode: string | null; branchName: string | null }[];
  disponibile: boolean;
}

/** Il nome di un comune con la provincia, come lo scrivono le tabelle dell'INAIL. */
export const townLabel = (m: Pick<InailTown, 'name' | 'provinceAbbr'>) =>
  `${m.name}${m.provinceAbbr ? ` (${m.provinceAbbr})` : ''}`;

const s = (v: string | null | undefined) => v ?? '';

function place(p: WorkInjuryPlace | null | undefined): WorkInjuryPlace {
  return {
    nation: s(p?.nation),
    istatCode: s(p?.istatCode),
    foreignTown: s(p?.foreignTown),
  };
}

function address(a: WorkInjuryAddress | null | undefined): WorkInjuryAddress {
  return {
    street: s(a?.street),
    number: s(a?.number),
    postalCode: s(a?.postalCode),
    place: place(a?.place ?? { nation: INAIL_ITALY }),
    asl: s(a?.asl),
  };
}

const phone = (p: WorkInjuryPhone | null | undefined): WorkInjuryPhone => ({
  prefix: s(p?.prefix) || '39',
  number: s(p?.number),
});

/**
 * Il lavoratore nel modulo: ogni testo è una stringa, ogni indirizzo c'è. Vale per l'infortunio e
 * per la malattia professionale (D320).
 */
export type InailWorkerForm = WorkInjuryContent['worker'] & {
  phone: WorkInjuryPhone;
  mobile: WorkInjuryPhone;
  residence: WorkInjuryAddress;
  domicile: WorkInjuryAddress;
  careDomicile: WorkInjuryAddress & { careOf: string };
};

/** Il modulo: ogni testo è una stringa, ogni parte facoltativa c'è, così i campi sono controllati. */
export interface WorkInjuryForm {
  tipo: WorkInjuryType;
  dataVisita: string;
  c: WorkInjuryContent & { worker: InailWorkerForm };
  /** Domicilio diverso dalla residenza, domicilio per le cure: si mandano solo se scelti. */
  conDomicilio: boolean;
  conDomicilioCure: boolean;
}

/**
 * Le parti del certificato come possono arrivare: complete dal servizio, ma una registrazione
 * incompleta (dati importati, una bozza vuota) non deve fermare la pagina.
 */
type Loose = Partial<Omit<WorkInjuryContent, 'event' | 'worker' | 'employer'>> & {
  event?: Partial<WorkInjuryContent['event']>;
  worker?: Partial<WorkInjuryContent['worker']>;
  employer?: Partial<WorkInjuryContent['employer']>;
};

export function formOf(w: WorkInjury): WorkInjuryForm {
  const loose = w.certificato as Loose;
  const c = {
    ...loose,
    infectiousDisease: loose.infectiousDisease ?? false,
    event: { ...loose.event },
    employer: { ...loose.employer },
    worker: {
      fiscalCode: '',
      lastName: '',
      firstName: '',
      sex: 'M' as const,
      birthDate: '',
      ...loose.worker,
    },
  };
  const prognosis = c.prognosis ?? { kind: 'none' };
  return {
    tipo: w.tipo,
    dataVisita: w.dataVisita,
    conDomicilio: !!c.worker.domicile,
    conDomicilioCure: !!c.worker.careDomicile,
    c: {
      ...c,
      visitIstat: s(c.visitIstat),
      deathDate: s(c.deathDate),
      priorInjuriesNotes: s(c.priorInjuriesNotes),
      objectiveExam: s(c.objectiveExam),
      diagnosis: s(c.diagnosis),
      prognosis:
        prognosis.kind === 'normal'
          ? { kind: 'normal', start: s(prognosis.start), end: s(prognosis.end) }
          : prognosis.kind === 'reserved'
            ? { kind: 'reserved', start: s(prognosis.start) }
            : prognosis,
      prescriptions: s(c.prescriptions),
      doctorNotes: s(c.doctorNotes),
      recognizedDisabilitiesNotes: s(c.recognizedDisabilitiesNotes),
      hospital: s(c.hospital),
      event: {
        date: s(c.event.date),
        time: s(c.event.time),
        place: s(c.event.place),
        location: place(c.event.location ?? { nation: INAIL_ITALY }),
        street: s(c.event.street),
        number: s(c.event.number),
        leftWorkDate: s(c.event.leftWorkDate),
        leftWorkTime: s(c.event.leftWorkTime),
        causes: s(c.event.causes),
        examsDone: s(c.event.examsDone),
      },
      employer: {
        name: s(c.employer.name),
        street: s(c.employer.street),
        number: s(c.employer.number),
        postalCode: s(c.employer.postalCode),
        istatCode: s(c.employer.istatCode),
        asl: s(c.employer.asl),
        task: s(c.employer.task),
      },
      worker: workerFormOf(c.worker),
    },
  };
}

/** Il lavoratore del certificato nel modulo (anche una bozza incompleta). */
export function workerFormOf(
  raw: Partial<WorkInjuryContent['worker']> | undefined,
): InailWorkerForm {
  const w = {
    fiscalCode: '',
    lastName: '',
    firstName: '',
    sex: 'M' as const,
    birthDate: '',
    ...raw,
  };
  return {
    ...w,
    sex: w.sex === 'F' ? 'F' : 'M',
    citizenship: s(w.citizenship),
    birthPlace: place(w.birthPlace),
    email: s(w.email),
    pec: s(w.pec),
    phone: phone(w.phone),
    mobile: phone(w.mobile),
    residence: address(w.residence),
    domicile: address(w.domicile),
    careDomicile: {
      ...address(w.careDomicile),
      careOf: s(w.careDomicile?.careOf),
    },
  };
}

const orNull = (v: string | null | undefined) => (v?.trim() ? v.trim() : null);

function placeBody(p: WorkInjuryPlace): WorkInjuryPlace {
  const italy = p.nation.trim().toUpperCase() === INAIL_ITALY;
  return {
    nation: p.nation.trim().toUpperCase(),
    istatCode: italy ? orNull(p.istatCode) : null,
    foreignTown: italy ? null : orNull(p.foreignTown),
  };
}

function addressBody(a: WorkInjuryAddress): WorkInjuryAddress {
  const italy = (a.place?.nation ?? '').trim().toUpperCase() === INAIL_ITALY;
  return {
    street: orNull(a.street),
    number: orNull(a.number),
    postalCode: italy ? orNull(a.postalCode) : null,
    place: a.place ? placeBody(a.place) : null,
    asl: italy ? orNull(a.asl) : null,
  };
}

const phoneBody = (p: WorkInjuryPhone) =>
  p.number.trim() ? { prefix: p.prefix.trim(), number: p.number.replace(/\s/g, '') } : null;

/** Il corpo per il servizio: i testi vuoti diventano null, le parti non scelte non si mandano. */
export function bodyOf(f: WorkInjuryForm) {
  const c = f.c;
  const w = c.worker;
  return {
    tipo: f.tipo,
    dataVisita: f.dataVisita,
    certificato: {
      visitIstat: c.visitIstat.trim(),
      infectiousDisease: c.infectiousDisease,
      deathDate: orNull(c.deathDate),
      judicialAutopsy: orNull(c.deathDate) ? (c.judicialAutopsy ?? null) : null,
      diagnosticFinding: orNull(c.deathDate) ? (c.diagnosticFinding ?? null) : null,
      priorInjuries: c.priorInjuries ?? null,
      priorInjuriesNotes: c.priorInjuries ? orNull(c.priorInjuriesNotes) : null,
      objectiveExam: orNull(c.objectiveExam),
      diagnosis: c.diagnosis.trim(),
      prognosis:
        c.prognosis.kind === 'normal'
          ? { kind: 'normal', start: orNull(c.prognosis.start), end: orNull(c.prognosis.end) }
          : c.prognosis.kind === 'reserved'
            ? { kind: 'reserved', start: orNull(c.prognosis.start) }
            : { kind: c.prognosis.kind },
      prescriptions: orNull(c.prescriptions),
      doctorNotes: orNull(c.doctorNotes),
      recognizedDisabilities: c.recognizedDisabilities ?? null,
      recognizedDisabilitiesNotes: c.recognizedDisabilities
        ? orNull(c.recognizedDisabilitiesNotes)
        : null,
      hospitalized: c.hospitalized ?? null,
      hospital: c.hospitalized ? orNull(c.hospital) : null,
      event: {
        date: c.event.date.trim(),
        time: orNull(c.event.time),
        place: c.event.place.trim(),
        location: placeBody(c.event.location),
        street: orNull(c.event.street),
        number: orNull(c.event.number),
        leftWorkDate: orNull(c.event.leftWorkDate),
        leftWorkTime: orNull(c.event.leftWorkTime),
        causes: c.event.causes.trim(),
        examsDone: orNull(c.event.examsDone),
      },
      employer: {
        name: orNull(c.employer.name),
        street: orNull(c.employer.street),
        number: orNull(c.employer.number),
        postalCode: orNull(c.employer.postalCode),
        istatCode: orNull(c.employer.istatCode),
        asl: orNull(c.employer.asl),
        task: orNull(c.employer.task),
      },
      worker: workerBodyOf(w, f.conDomicilio, f.conDomicilioCure),
    },
  };
}

/** Il lavoratore per il servizio: domicilio e domicilio per le cure solo se scelti. */
export function workerBodyOf(w: InailWorkerForm, withDomicile: boolean, withCareDomicile: boolean) {
  return {
    fiscalCode: w.fiscalCode.trim().toUpperCase(),
    lastName: w.lastName.trim(),
    firstName: w.firstName.trim(),
    sex: w.sex,
    birthDate: w.birthDate,
    citizenship: w.citizenship.trim().toUpperCase(),
    birthPlace: placeBody(w.birthPlace),
    email: orNull(w.email),
    pec: orNull(w.pec),
    phone: phoneBody(w.phone),
    mobile: phoneBody(w.mobile),
    residence: addressBody(w.residence),
    domicile: withDomicile ? addressBody(w.domicile) : null,
    careDomicile: withCareDomicile
      ? { ...addressBody(w.careDomicile), careOf: orNull(w.careDomicile.careOf) }
      : null,
  };
}

/**
 * La sezione del modulo di un problema dei controlli, dal nome del campo dello schema dell'INAIL:
 * i problemi si mostrano anche accanto alla loro sezione.
 */
export function sectionOf(
  field: string,
): 'certificato' | 'evento' | 'sanitari' | 'lavoratore' | 'datore' | 'medico' {
  if (field.startsWith('Evento')) return 'evento';
  if (field.startsWith('Lavoratore')) return 'lavoratore';
  if (field.startsWith('DatoreLavoro')) return 'datore';
  if (field.startsWith('Medico')) return 'medico';
  if (
    ['IdentificativoCertificatoUtente', 'TipoCertificato', 'CodiceISTAT', 'DataVisita'].includes(
      field,
    )
  )
    return 'certificato';
  return 'sanitari';
}
