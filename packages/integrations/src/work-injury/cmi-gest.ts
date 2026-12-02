import {
  INAIL_ITALY,
  type WorkInjuryAddress,
  type WorkInjuryInput,
  type WorkInjuryPhone,
  type WorkInjuryPlace,
} from '@mmg/domain';

/**
 * Invio del certificato di infortunio dal programma, con il servizio dell'INAIL per i programmi
 * dei medici: «CMI-CertificatoMedicoInfortunioGest» (D319). Qui il contratto del messaggio:
 *
 * - campi, obbligatorietà e formati dalle specifiche «IRest_Gest_v1.1» (in produzione dal
 *   13/05/2026), foglio «InviaCertificato-Request»;
 * - nomi e tipi dal descrittore OpenAPI del servizio, versione 1.0 (catalogo dell'INAIL, ambiente
 *   di collaudo): tutti testi, tranne quattro sì/no veri (assenzaPrognosi, prognosiRiservata,
 *   riscontroDiagnostico, autopsiaGiudiziaria); copia in `inail-ufficiale/`, controllata da una
 *   prova;
 * - risposta: foglio «InviaCertificato-Response», con gli errori e gli avvisi della «Codifica degli
 *   errori» v1.5, letta qui sotto.
 *
 * Il contenuto è lo stesso del file XML 2.1 (D318): i controlli del dominio valgono anche qui. Le
 * date vanno come gg/mm/aaaa, ora e minuti separati, i sì/no di testo come SI e NO; un testo
 * facoltativo senza valore non si manda («potrà essere omesso dal payload», legenda delle
 * specifiche). Il programma non chiama l'INAIL da qui (regola 7): il colloquio è nel servizio, con
 * un simulatore.
 */

/** Anagrafica del lavoratore (AnagraficaDTO). */
export interface CmiWorker {
  codiceFiscale: string;
  cognome: string;
  nome: string;
  sesso: string;
  dataNascita: string;
  nazione: string;
  comuneNascita?: string;
  comuneEsteroNascita?: string;
  cittadinanza: string;
  prefissoInternazionale?: string;
  telefono?: string;
  prefissoInternazionaleCell?: string;
  cellulare?: string;
  email?: string;
  pec?: string;
  nazioneResidenza: string;
  comuneResidenza?: string;
  comuneEsteroResidenza?: string;
  indirizzoResidenza?: string;
  civicoResidenza?: string;
  capResidenza?: string;
  aslResidenza?: string;
  nazioneDomicilio?: string;
  comuneDomicilio?: string;
  comuneEsteroDomicilio?: string;
  indirizzoDomicilio?: string;
  civicoDomicilio?: string;
  capDomicilio?: string;
  aslDomicilio?: string;
  nazioneDomCure?: string;
  comuneDomCure?: string;
  comuneEsteroDomCure?: string;
  indirizzoDomCure?: string;
  civicoDomCure?: string;
  pressoDomCure?: string;
  capDomCure?: string;
  aslDomCure?: string;
}

/** Rapporto di lavoro (LavoroDTO): tutto facoltativo. */
export interface CmiEmployment {
  denominazioneDatLav?: string;
  comuneDatLav?: string;
  indirizzoDatLav?: string;
  civicoDatLav?: string;
  capDatLav?: string;
  aslDatLav?: string;
  mansione?: string;
}

/** L'evento come dichiarato dal lavoratore (InfortunioDTO). */
export interface CmiEvent {
  dataEvento: string;
  oraEvento?: string;
  minutiEvento?: string;
  luogoEvento: string;
  nazioneEvento: string;
  comuneEvento?: string;
  comuneEsteroEvento?: string;
  indirizzoEvento?: string;
  civicoEvento?: string;
  dataAbbandonoLavoro?: string;
  oraAbbandonoLavoro?: string;
  minutiAbbandonoLavoro?: string;
  causeEvento: string;
}

/** Dati sanitari (DatiSanitariDTO). */
export interface CmiMedical {
  dataVisita: string;
  tipoCertificato: string;
  diagnosi: string;
  malattiaInfettiva: 'SI' | 'NO';
  prognosiDal?: string;
  prognosiAl?: string;
  assenzaPrognosi: boolean;
  prognosiRiservata: boolean;
  dataDecesso?: string;
  riscontroDiagnostico: boolean;
  autopsiaGiudiziaria: boolean;
  ricoveroOspedaliero?: 'SI' | 'NO';
  strutturaRicovero?: string;
  accertamenti?: string;
  prescrizioni?: string;
  esameObiettivo?: string;
  esitiDiAltreLesioni?: 'SI' | 'NO';
  esitiDiAltreLesioniDesc?: string;
  invaliditaRiconosciute?: 'SI' | 'NO';
  invaliditaRiconosciuteDesc?: string;
  osservazioni?: string;
  comuneInvio: string;
}

/** Il medico certificatore (MedicoDTO): deve essere chi invia. */
export interface CmiDoctor {
  cognomeMedCert: string;
  nomeMedCert: string;
  codiceFiscaleMedCert: string;
}

/** Corpo di «PDD_InviaCertificato» (CertificatoRequestWrapper). */
export interface CmiCertificateRequest {
  idEsterno: string;
  anagrafica: CmiWorker;
  lavoro: CmiEmployment;
  infortunio: CmiEvent;
  datiSanitari: CmiMedical;
  medico: CmiDoctor;
}

/** Risposta (CertificatoResponseWrapper). Con errori, gli altri campi sono vuoti. */
export interface CmiCertificateResponse {
  idCertificato: string | null;
  idEsterno: string | null;
  protocollo: string | null;
  /** Codice e descrizione della sede INAIL competente: «codice-descrizione». */
  sedeInail: string | null;
  codFis: string | null;
  dataEvento: string | null;
  dataInvio: string | null;
  errors: string[];
  warnings: string[];
}

const clean = (v: string | null | undefined): string => (v ?? '').replace(/\r\n?/g, '\n').trim();

/** Un testo facoltativo: senza valore non si manda. */
function opt(v: string | null | undefined): string | undefined {
  const t = clean(v);
  return t ? t : undefined;
}

/** «2026-12-02» → «02/12/2026», il formato gg/mm/aaaa delle specifiche. */
export function cmiDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean(iso));
  if (!m) throw new Error(`Data non valida per l’INAIL: ${iso}`);
  return `${m[3]}/${m[2]}/${m[1]}`;
}

/** «02/12/2026» → «2026-12-02»; null se non è una data in quel formato. */
export function cmiDateToIso(value: string | null | undefined): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(clean(value));
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

const optDate = (v: string | null | undefined) => (clean(v) ? cmiDate(clean(v)) : undefined);

/** Ora e minuti separati (oraEvento e minutiEvento, «hh» e «mm»). */
function hoursMinutes(v: string | null | undefined): { h?: string; m?: string } {
  const t = clean(v);
  if (!t) return {};
  const [h, m] = t.split(':');
  return { h, m };
}

const yesNo = (v: boolean | null | undefined): 'SI' | 'NO' | undefined =>
  v === null || v === undefined ? undefined : v ? 'SI' : 'NO';

const isItaly = (p: WorkInjuryPlace | null | undefined) =>
  clean(p?.nation).toUpperCase() === INAIL_ITALY;

/** Comune: in Italia il codice ISTAT, all'estero il nome del comune. */
function town(p: WorkInjuryPlace | null | undefined): { istat?: string; foreign?: string } {
  if (!p || !clean(p.nation)) return {};
  return isItaly(p) ? { istat: opt(p.istatCode) } : { foreign: opt(p.foreignTown) };
}

/** Un indirizzo con i suffissi del servizio (Residenza, Domicilio, DomCure). CAP e ASL solo in Italia. */
function address(
  a: WorkInjuryAddress | null | undefined,
  suffix: string,
): Record<string, string | undefined> {
  if (!a?.place || !clean(a.place.nation)) return {};
  const t = town(a.place);
  const italy = isItaly(a.place);
  return {
    [`nazione${suffix}`]: clean(a.place.nation).toUpperCase(),
    [`comune${suffix}`]: t.istat,
    [`comuneEstero${suffix}`]: t.foreign,
    [`indirizzo${suffix}`]: opt(a.street),
    [`civico${suffix}`]: opt(a.number),
    [`cap${suffix}`]: italy ? opt(a.postalCode) : undefined,
    [`asl${suffix}`]: italy ? opt(a.asl)?.toUpperCase() : undefined,
  };
}

function phone(p: WorkInjuryPhone | null | undefined): { prefix?: string; number?: string } {
  if (!p || !clean(p.prefix) || !clean(p.number)) return {};
  return { prefix: clean(p.prefix), number: clean(p.number) };
}

/** Senza le chiavi con valore `undefined`: il JSON non le porta. */
function compact<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}

/**
 * Il corpo della richiesta per un certificato già controllato dal dominio. Le scelte della prognosi
 * diventano i tre campi alternativi del servizio; autopsia e riscontro diagnostico valgono solo
 * con la data del decesso, come nel file XML.
 */
export function cmiRequestOf(c: WorkInjuryInput): CmiCertificateRequest {
  const w = c.worker;
  const e = c.event;
  const employer = c.employer ?? {};
  const death = clean(c.deathDate);
  const p = c.prognosis;
  const birth = town(w.birthPlace);
  const event = town(e.location);
  const time = hoursMinutes(e.time);
  const left = hoursMinutes(e.leftWorkTime);
  const tel = phone(w.phone);
  const cell = phone(w.mobile);
  return {
    idEsterno: clean(c.identifier),
    anagrafica: compact({
      codiceFiscale: clean(w.fiscalCode).toUpperCase(),
      cognome: clean(w.lastName),
      nome: clean(w.firstName),
      sesso: w.sex,
      dataNascita: cmiDate(w.birthDate),
      nazione: clean(w.birthPlace.nation).toUpperCase(),
      comuneNascita: birth.istat,
      comuneEsteroNascita: birth.foreign,
      cittadinanza: clean(w.citizenship).toUpperCase(),
      prefissoInternazionale: tel.prefix,
      telefono: tel.number,
      prefissoInternazionaleCell: cell.prefix,
      cellulare: cell.number,
      email: opt(w.email),
      pec: opt(w.pec),
      ...address(w.residence, 'Residenza'),
      ...address(w.domicile, 'Domicilio'),
      ...address(w.careDomicile, 'DomCure'),
      pressoDomCure: w.careDomicile?.place ? opt(w.careDomicile.careOf) : undefined,
    } as CmiWorker),
    lavoro: compact({
      denominazioneDatLav: opt(employer.name),
      comuneDatLav: opt(employer.istatCode),
      indirizzoDatLav: opt(employer.street),
      civicoDatLav: opt(employer.number),
      capDatLav: opt(employer.postalCode),
      aslDatLav: opt(employer.asl)?.toUpperCase(),
      mansione: opt(employer.task),
    }),
    infortunio: compact({
      dataEvento: cmiDate(e.date),
      oraEvento: time.h,
      minutiEvento: time.m,
      luogoEvento: clean(e.place),
      nazioneEvento: clean(e.location.nation).toUpperCase(),
      comuneEvento: event.istat,
      comuneEsteroEvento: event.foreign,
      indirizzoEvento: opt(e.street),
      civicoEvento: opt(e.number),
      dataAbbandonoLavoro: optDate(e.leftWorkDate),
      oraAbbandonoLavoro: left.h,
      minutiAbbandonoLavoro: left.m,
      causeEvento: clean(e.causes),
    }),
    datiSanitari: compact({
      dataVisita: cmiDate(c.visitDate),
      tipoCertificato: c.type,
      diagnosi: clean(c.diagnosis),
      malattiaInfettiva: c.infectiousDisease ? 'SI' : 'NO',
      prognosiDal: p.kind === 'normal' || p.kind === 'reserved' ? optDate(p.start) : undefined,
      prognosiAl: p.kind === 'normal' ? optDate(p.end) : undefined,
      assenzaPrognosi: p.kind === 'absent',
      prognosiRiservata: p.kind === 'reserved',
      dataDecesso: death ? cmiDate(death) : undefined,
      riscontroDiagnostico: Boolean(death && c.diagnosticFinding),
      autopsiaGiudiziaria: Boolean(death && c.judicialAutopsy),
      ricoveroOspedaliero: yesNo(c.hospitalized),
      strutturaRicovero: opt(c.hospital),
      accertamenti: opt(e.examsDone),
      prescrizioni: opt(c.prescriptions),
      esameObiettivo: opt(c.objectiveExam),
      esitiDiAltreLesioni: yesNo(c.priorInjuries),
      esitiDiAltreLesioniDesc: opt(c.priorInjuriesNotes),
      invaliditaRiconosciute: yesNo(c.recognizedDisabilities),
      invaliditaRiconosciuteDesc: opt(c.recognizedDisabilitiesNotes),
      osservazioni: opt(c.doctorNotes),
      comuneInvio: clean(c.visitIstat),
    }),
    medico: {
      cognomeMedCert: clean(c.doctor.lastName),
      nomeMedCert: clean(c.doctor.firstName),
      codiceFiscaleMedCert: clean(c.doctor.fiscalCode).toUpperCase(),
    },
  };
}

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const list = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim())
    : [];

/** La risposta del servizio, letta con tolleranza: campi mancanti o null diventano null. */
export function cmiResponseOf(body: unknown): CmiCertificateResponse {
  const o = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  return {
    idCertificato: text(o.idCertificato),
    idEsterno: text(o.idEsterno),
    protocollo: text(o.protocollo),
    // Il foglio della risposta scrive «sedeinail», l'esempio e il descrittore «sedeInail».
    sedeInail: text(o.sedeInail ?? o.sedeinail),
    codFis: text(o.codFis),
    dataEvento: text(o.dataEvento),
    dataInvio: text(o.dataInvio),
    errors: list(o.errors),
    warnings: list(o.warnings),
  };
}

/**
 * Codifica degli errori del servizio, versione 1.5 (in produzione dal 13/05/2026), dal file
 * ufficiale «CMI-CodificaErrori_v1.5» (copia in `inail-ufficiale/`, controllata da una prova). Un
 * codice ha undici caratteri: tipologia (1), soggetto (3), campo (4), messaggio (3); per esempio
 * E0100071002 è l'errore nell'anagrafica del lavoratore sul codice ISTAT del comune di nascita,
 * «errato e/o contenente caratteri non validi».
 */
export const INAIL_ERRORS_VERSION = '1.5';

/**
 * «Certificato duplicato» sull'identificativo dato dal programma (codifica v1.5: soggetto 000
 * «GENERALE», campo 1300 «IDENTIFICATIVO ESTERNO ASSEGNATO DALLA STRUTTURA», messaggio 039): l'INAIL
 * ha già quel certificato. Dopo una risposta persa vuol dire che il primo invio era arrivato.
 */
export const INAIL_DUPLICATE_CERTIFICATE = 'E0001300039';

/** Foglio «Tipologia»: E errore, W avviso. */
export const INAIL_ERROR_KINDS: Readonly<Record<string, string>> = {
  E: 'Errore',
  W: 'Warning',
};

/** Foglio «Soggetto»: la parte del certificato. */
export const INAIL_ERROR_SUBJECTS: Readonly<Record<string, string>> = {
  '000': 'GENERALE',
  '010': 'ANAGRAFICA LAVORATORE',
  '019': 'RAPPORTO DI LAVORO',
  '040': "DESCRIZIONE DELL' INFORTUNIO DICHIARATA DAL LAVORATORE",
  '060': 'DATI SANITARI',
  '120': 'MEDICO CERTIFICATORE',
  '130': 'UTENTE',
};

/** Foglio «Campo» (il campo 0000, senza descrizione, è il certificato intero). */
export const INAIL_ERROR_FIELDS: Readonly<Record<string, string>> = {
  '0000': '',
  '0010': 'NOME',
  '0020': 'COGNOME',
  '0030': 'CODICE FISCALE',
  '0040': 'SESSO',
  '0050': 'DATA DI NASCITA',
  '0060': 'NAZIONE DI RESIDENZA',
  '0061': 'NAZIONE DI NASCITA',
  '0063': 'NAZIONE DI DOMICILIO',
  '0064': 'NAZIONE DEL DOMICILIO CURE',
  '0065': 'NAZIONE DEL LUOGO INFORTUNIO',
  '0070': 'CODICE ISTAT DEL COMUNE DEL LUOGO INFORTUNIO',
  '0071': 'CODICE ISTAT COMUNE DI NASCITA',
  '0072': 'CODICE ISTAT COMUNE DI RESIDENZA',
  '0073': 'CODICE ISTAT COMUNE DEL LUOGO DI RILASCIO CERTIFICATO',
  '0074': 'CODICE ISTAT COMUNE DI DOMICILIO',
  '0075': 'CODICE ISTAT DEL COMUNE DI DOMICILIO CURE',
  '0077': 'CODICE ISTAT DEL COMUNE DEL DATORE DI LAVORO',
  '0080': 'CAP DEL DATORE DI LAVORO',
  '0081': 'CAP DI RESIDENZA',
  '0082': 'CAP DI DOMICILIO',
  '0083': 'CAP DEL DOMICILIO CURE',
  '0084': 'CAP DEL LUOGO INFORTUNIO',
  '0091': 'ASL DI RESIDENZA',
  '0092': 'ASL DI DOMICILIO',
  '0093': 'ASL DI DOMICILIO CURE',
  '0095': 'ASL DEL DATORE DI LAVORO',
  '0100': 'INDIRIZZO DEL DATORE DI LAVORO',
  '0101': 'INDIRIZZO DI RESIDENZA',
  '0102': 'NUMERO CIVICO DI RESIDENZA',
  '0103': 'INDIRIZZO DI DOMICILIO',
  '0104': 'NUMERO CIVICO DI DOMICILIO',
  '0105': 'INDIRIZZO DI DOMICILIO CURE',
  '0106': 'NUMERO CIVICO DI DOMICILIO CURE',
  '0107': 'INDIRIZZO DEL LUOGO INFORTUNIO',
  '0109': 'NUMERO CIVICO DEL DATORE DI LAVORO',
  '0110': 'DESCRIZIONE COMUNE ESTERO DI RESIDENZA',
  '0111': 'DESCRIZIONE COMUNE ESTERO DI DOMICILIO',
  '0112': 'DESCRIZIONE COMUNE ESTERO DI DOMICILIO CURE',
  '0113': 'DESCRIZIONE COMUNE ESTERO DEL LUOGO INFORTUNIO',
  '0114': 'DESCRIZIONE COMUNE ESTERO DI NASCITA',
  '0115': 'NUMERO CIVICO DEL LUOGO INFORTUNIO',
  '0122': 'NUMERO TELEFONO',
  '0123': 'PREFISSO INTERNAZIONALE TELEFONO',
  '0124': 'PREFISSO INTERNAZIONALE CELLULARE',
  '0125': 'RECAPITI',
  '0126': 'NUMERO CELLULARE',
  '0202': 'PRESSO',
  '0205': 'EMAIL LAVORATORE',
  '0206': 'PEC LAVORATORE',
  '0440': 'DATA ABBANDONO LAVORO',
  '0450': 'ORA ABBANDONO LAVORO',
  '0451': 'MINUTI ABBANDONO LAVORO',
  '0500': 'ACCERTAMENTI',
  '0640': 'MALATTIA INFETTIVA',
  '0650': 'DATA DEL DECESSO',
  '0670': 'DATA DELLA VISITA',
  '0690': 'AUTOPSIA GIUDIZIARIA',
  '0710': 'TIPO CERTIFICATO',
  '0720': 'DIAGNOSI',
  '0730': 'ESAME OBIETTIVO',
  '0750': 'DATA INIZIO PROGNOSI',
  '0760': 'DATA FINE PROGNOSI',
  '0761': 'PROGNOSI RISERVATA',
  '0762': 'ASSENZA PROGNOSI',
  '0781': "INVALIDITA' RICONOSCIUTE",
  '0790': 'RICOVERO OSPEDALIERO',
  '0801': 'RISCONTRO DIAGNOSTICO',
  '0802': 'PRESCRIZIONI',
  '0803': 'ESITI DI ALTRE LESIONI',
  '0804': "DESCRIZIONE INVALIDITA' RICONOSCIUTE",
  '0830': 'DESCRIZIONE ESITI DI ALTRE LESIONI',
  '0860': 'DATORE DI LAVORO',
  '0940': 'DATA EVENTO O MANIFESTAZIONE DELLA MALATTIA INFETTIVA',
  '0959': 'ORA EVENTO',
  '1110': 'CAUSE E CIRCOSTANZE',
  '1120': 'MANSIONE',
  '1160': 'OSSERVAZIONI',
  '1170': 'STRUTTURA DI RICOVERO',
  '1200': 'COGNOME MEDICO',
  '1210': 'NOME MEDICO',
  '1220': 'CODICE FISCALE MEDICO',
  '1290': 'CODICE FORNITORE DELLA STRUTTURA OSPEDALIERA',
  '1291': 'CODICE PATRONATO / UFFICIO ZONALE',
  '1300': 'IDENTIFICATIVO ESTERNO ASSEGNATO DALLA STRUTTURA',
  '2006': "LUOGO/LOCALITA' DEI LAVORI/UNITA' PRODUTTIVA/STRUTTURA/NAVE IN CUI E' AVVENUTO L'EVENTO",
  '2007': 'CITTADINANZA',
};

/** Foglio «Messaggio». */
export const INAIL_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  '001': 'Mancante',
  '002': 'errato e/o contenente caratteri non validi',
  '003': 'inesistente o non congruente o non presente in archivio',
  '031': 'Errore in fase di acquisizione',
  '037':
    "La data di fine prognosi ('prognosiAl') non può essere minore della data di inizio prognosi ('prognosiDal')",
  '039': 'Certificato duplicato',
  '080': 'non richiesto/a',
  '091': 'da non valorizzare',
  '100':
    "Se la nazione di residenza ('nazioneResidenza') è estera quella di domicilio ('nazioneDomicilio') deve essere italiana",
  '110':
    "Se 'dataDecesso' e 'dataEvento' coincidono non può essere presente il periodo di prognosi ('prognosiDal' e 'prognosiAl')",
  '120':
    "Il periodo di prognosi ('prognosiDal' e 'prognosiAl') può essere compreso soltanto tra 'dataDecesso' e 'dataEvento'",
  '140': 'età infortunato maggiore di 81 anni o minore di 10 anni',
  '150': 'maggiore della data di invio',
  '160': "minore della data evento/manifestazione della malattia ('dataEvento')",
  '170': "maggiore della 'dataVisita'",
  '180':
    "è minore della data evento/manifestazione della malattia ('dataEvento') o maggiore della data di invio",
  '190': "non è uguale alla data di fine prognosi ('prognosiAl')",
  '201': "maggiore della 'dataDecesso'",
  '202': 'deve essere uguale alla data corrente',
  '203': 'Json non valido',
  '204': 'Payload di richiesta non completo',
};

export interface InailMessage {
  code: string;
  /** E errore, W avviso. */
  kind: 'E' | 'W' | null;
  subject: string | null;
  field: string | null;
  message: string | null;
  /** In chiaro, con le parole della codifica; con un codice sconosciuto, il codice. */
  text: string;
}

/** Un codice dell'INAIL in chiaro. Le parti che la codifica non conosce restano come codici. */
export function decodeInailMessage(code: string): InailMessage {
  const c = clean(code).toUpperCase();
  const m = /^([EW])(\d{3})(\d{4})(\d{3})$/.exec(c);
  if (!m) return { code: c, kind: null, subject: null, field: null, message: null, text: c };
  const [, kind, s, f, msg] = m as unknown as [string, 'E' | 'W', string, string, string];
  const subject = INAIL_ERROR_SUBJECTS[s] ?? null;
  const field = INAIL_ERROR_FIELDS[f] || null;
  const message = INAIL_ERROR_MESSAGES[msg] ?? null;
  const parts = [subject ?? `soggetto ${s}`, field ?? (f === '0000' ? null : `campo ${f}`)].filter(
    (x): x is string => x !== null,
  );
  return {
    code: c,
    kind,
    subject,
    field,
    message,
    text: `${parts.join(', ')}: ${message ?? `messaggio ${msg}`}`,
  };
}
