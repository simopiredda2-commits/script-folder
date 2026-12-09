import {
  checkInailDoctor,
  checkInailEmployerPlace,
  checkInailWorker,
  checkInailWorkerTables,
  hasInvalidXmlCharacter,
  type IssueSink,
  WORK_INJURY_MIN_DATE,
  WORK_INJURY_PATTERNS,
  type WorkInjuryInput,
  type WorkInjuryIssue,
  type WorkInjuryPrognosis,
  type WorkInjuryTables,
  workInjuryDeadline,
} from './work-injury';

/**
 * Certificato medico di malattia professionale all'INAIL (D320). Come quello di infortunio lo
 * manda il medico che presta la prima assistenza, solo per via telematica e contestualmente alla
 * compilazione (art. 53 del DPR 1124/1965, come modificato dall'art. 21 del d.lgs. 151/2015): il
 * servizio è nazionale e sta nel nucleo.
 *
 * Per la malattia professionale l'INAIL non ha l'invio tramite file: il medico compila il
 * certificato sul servizio online («Certificati di malattia professionale online», manuale utente
 * V1.1 dell'08/11/2016) e il programma prepara la scheda con i dati nell'ordine del servizio,
 * poi registra il numero che l'INAIL dà. Il servizio dei gestionali (CMP Gest) ha solo il
 * descrittore 1.0: specifiche, tabelle e codici d'errore sono chiesti all'INAIL.
 *
 * Campi dal modulo Mod. 5 SS bis (aggiornato al 10/10/2014) e dal manuale: tipo, lavoratore,
 * anamnesi lavorativa con il rischio, fino a 10 malattie dello stesso rischio con la lista e il
 * codice dell'elenco dell'art. 139 se ci sono, prognosi, anamnesi, dati del certificato. Sono
 * controlli di forma: nessuna valutazione clinica (regola 3).
 *
 * Con l'invio telematico è assolto l'obbligo di denuncia dell'art. 139 ai fini del Registro
 * nazionale, per le malattie dell'elenco (art. 21, c. 3, d.lgs. 151/2015); resta l'obbligo del
 * medico verso l'ASL e l'Ispettorato del lavoro (circolare INAIL n. 10 del 21/03/2016, § 6):
 * il programma lo tiene come passo a sé.
 */

/** Tipi del certificato (manuale V1.1, § 4.5; Mod. 5 SS bis). */
export const OCCUPATIONAL_DISEASE_TYPES = [
  'primo',
  'continuativo',
  'definitivo',
  'riammissione',
] as const;
export type OccupationalDiseaseType = (typeof OCCUPATIONAL_DISEASE_TYPES)[number];
export const OCCUPATIONAL_DISEASE_TYPE_LABELS: Record<OccupationalDiseaseType, string> = {
  primo: 'Primo',
  continuativo: 'Continuativo',
  definitivo: 'Definitivo',
  riammissione: 'Riammissione in temporanea',
};

/** Malattie al più in un certificato, tutte dello stesso rischio (manuale V1.1, § 4.3.3). */
export const OCCUPATIONAL_DISEASE_MAX_DISEASES = 10;
/** Attività lavorative precedenti al più (manuale V1.1, § 4.2; Mod. 5 SS bis, pagina 3). */
export const OCCUPATIONAL_DISEASE_MAX_PREVIOUS = 6;

/** Le liste dell'elenco dell'art. 139. */
export const OCCUPATIONAL_DISEASE_LISTS = ['I', 'II', 'III'] as const;
export type OccupationalDiseaseListName = (typeof OCCUPATIONAL_DISEASE_LISTS)[number];
export const OCCUPATIONAL_DISEASE_LIST_LABELS: Record<OccupationalDiseaseListName, string> = {
  I: 'Lista I: origine lavorativa di elevata probabilità',
  II: 'Lista II: origine lavorativa di limitata probabilità',
  III: 'Lista III: origine lavorativa possibile',
};

/**
 * Codice identificativo dell'elenco: lista, gruppo, numero dell'agente (e sottonumero), col punto
 * finale (nota (#) dell'allegato del DM 15 novembre 2023).
 */
export const OCCUPATIONAL_DISEASE_CODE_PATTERN = /^(I|II|III)\.([1-7])\.(\d{2})\.(?:(\d{2})\.)?$/;

/** Uno o più codici o intervalli ICD-10 separati da uno spazio (come li stampa l'elenco). */
export const ICD10_TEXT_PATTERN =
  /^[A-Z]\d{2}(?:\.\d{1,2})?(?:-[A-Z]\d{2}(?:\.\d{1,2})?)?(?: [A-Z]\d{2}(?:\.\d{1,2})?(?:-[A-Z]\d{2}(?:\.\d{1,2})?)?)*$/;

/** «Assicurato» (Mod. 5 SS bis; manuale V1.1, § 4.2). */
export const INSURED_KINDS = ['dipendente', 'autonomo', 'altro'] as const;
export type InsuredKind = (typeof INSURED_KINDS)[number];
export const INSURED_KIND_LABELS: Record<InsuredKind, string> = {
  dipendente: 'Dipendente',
  autonomo: 'Autonomo',
  altro: 'Altro',
};

/** «Settore lavorativo» (Mod. 5 SS bis; il sotto-settore si scrive per esteso, nota 3). */
export const WORK_SECTORS = [
  'agricoltura',
  'industria',
  'artigianato',
  'servizi',
  'pubblica_amministrazione',
] as const;
export type WorkSector = (typeof WORK_SECTORS)[number];
export const WORK_SECTOR_LABELS: Record<WorkSector, string> = {
  agricoltura: 'Agricoltura, silvicoltura e pesca',
  industria: 'Industria',
  artigianato: 'Artigianato',
  servizi: 'Servizi',
  pubblica_amministrazione: 'Pubblica Amministrazione',
};

/** «In qualità di» per il medico di medicina generale (Mod. 5 SS bis, nota 4, voce 1). */
export const OCCUPATIONAL_DISEASE_DOCTOR_KIND = 'Medico di famiglia';

/** Un datore di lavoro, con il suo indirizzo, il settore e la mansione. */
export interface OccupationalEmployer {
  /** Cognome e nome o ragione sociale (e nome della nave per un lavoratore marittimo). */
  name: string;
  from?: string | null;
  to?: string | null;
  street?: string | null;
  number?: string | null;
  postalCode?: string | null;
  /** Comune (codice ISTAT, tabelle dell'INAIL). */
  istatCode?: string | null;
  sector?: WorkSector | null;
  subsector?: string | null;
  /** Attività lavorativa o mansione. */
  task?: string | null;
}

/** Il luogo di lavoro abituale. */
export interface OccupationalWorkplace {
  street?: string | null;
  number?: string | null;
  postalCode?: string | null;
  istatCode?: string | null;
  asl?: string | null;
}

/** Un'attività lavorativa precedente, non legata alla malattia (Mod. 5 SS bis, pagina 3). */
export interface OccupationalPreviousWork {
  /** MM/AAAA come AAAA-MM. */
  from?: string | null;
  to?: string | null;
  employer: string;
  town?: string | null;
  sector?: string | null;
  risk?: string | null;
  task?: string | null;
}

/** Una malattia del certificato: dall'elenco dell'art. 139 o fuori. */
export interface OccupationalDiseaseItem {
  inList: boolean;
  list?: OccupationalDiseaseListName | null;
  /** Codice identificativo dell'elenco (I.2.04.), solo se inList. */
  code?: string | null;
  description: string;
  /** Codice ICD-10, o i codici dell'elenco come stampati. */
  icd10?: string | null;
  firstDiagnosisDate: string;
}

export interface OccupationalDiseaseInput {
  type: OccupationalDiseaseType;
  /** Data e comune del rilascio (codice ISTAT, tabelle dell'INAIL). */
  issueDate: string;
  issueIstat: string;
  worker: WorkInjuryInput['worker'];
  /** Data della morte, se la malattia l'ha causata (manuale V1.1, § 4.1.1 e § 4.3.1). */
  deathDate?: string | null;
  /** Disposizione dell'autopsia: solo con la data della morte. */
  autopsy?: boolean | null;
  work: {
    /** Attualmente in attività lavorativa. */
    currentlyWorking: boolean;
    insuredKind: InsuredKind;
    insuredOther?: string | null;
    /** L'ultimo o l'attuale datore di lavoro. */
    last: OccupationalEmployer;
    workplace?: OccupationalWorkplace | null;
    /** Il datore attuale è quello per cui il lavoratore svolge o svolgeva l'attività che ha presumibilmente causato la malattia. */
    lastIsCausing: boolean;
    causing?: OccupationalEmployer | null;
    /** Attività svolta per conto del datore di lavoro presso un'altra azienda. */
    otherCompany?: { name: string; istatCode?: string | null; postalCode?: string | null } | null;
    /** Rischio: agente, lavorazione o esposizione per patologia. */
    risk: string;
    /** La lista dell'elenco a cui l'agente è legato, se scelto dall'elenco. */
    riskList?: OccupationalDiseaseListName | null;
    previous: OccupationalPreviousWork[];
  };
  diseases: OccupationalDiseaseItem[];
  /** Eventuale data di abbandono del lavoro (per i marittimi, l'ultimo sbarco). */
  leftWorkDate?: string | null;
  /** Con prognosi (periodo), riservata, senza prognosi; nessuna con la morte. */
  prognosis: WorkInjuryPrognosis;
  anamnesis: {
    remote?: string | null;
    priorSequelae?: boolean | null;
    priorSequelaeNotes?: string | null;
    civilInvalid?: boolean | null;
    inpsInvalid?: boolean | null;
    /** «Altro (specificare)». */
    otherInvalidity?: string | null;
    recent?: string | null;
  };
  objectiveExam?: string | null;
  specialistExams?: string | null;
  therapy?: string | null;
  permanentDisabilityPresumed?: boolean | null;
  /** Ricovero ospedaliero presso. */
  hospital?: string | null;
  doctorNotes?: string | null;
  doctor: { fiscalCode: string; lastName: string; firstName: string };
}

const blank = (s: string | null | undefined) => !s || !s.trim();
const isoDate = /^\d{4}-\d{2}-\d{2}$/;

/** Il giorno esiste: Date.parse accetta il 30 febbraio e lo sposta al 2 marzo. */
function realDay(value: string): boolean {
  const ms = Date.parse(`${value}T12:00:00Z`);
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}
const isoMonth = /^\d{4}-(0[1-9]|1[0-2])$/;
/** Lunghezza dei testi liberi: il servizio non la scrive; un limite contro i testi incollati per errore. */
export const OCCUPATIONAL_DISEASE_TEXT_MAX = 2000;

function checkChars(
  value: string | null | undefined,
  field: string,
  label: string,
  add: IssueSink,
) {
  if (value && hasInvalidXmlCharacter(value))
    add(field, `${label}: contiene un carattere non ammesso`);
}

function checkText(value: string | null | undefined, field: string, label: string, add: IssueSink) {
  if (value && value.trim().length > OCCUPATIONAL_DISEASE_TEXT_MAX)
    add(field, `${label}: al più ${OCCUPATIONAL_DISEASE_TEXT_MAX} caratteri`);
  checkChars(value, field, label, add);
}

function checkDate(
  value: string | null | undefined,
  field: string,
  label: string,
  add: IssueSink,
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

/** Un datore di lavoro: nome, periodo, comune, settore e mansione; `required` chiede i campi. */
function checkEmployer(
  e: OccupationalEmployer | null | undefined,
  field: string,
  label: string,
  opts: { endRequired: boolean; today: string },
  add: IssueSink,
) {
  if (!e) {
    add(field, `${label}: manca`);
    return;
  }
  if (blank(e.name)) add(`${field}.denominazione`, `${label}: manca il nome o la ragione sociale`);
  checkText(e.name, `${field}.denominazione`, label, add);
  const from = checkDate(e.from, `${field}.dal`, `${label}, inizio dell'attività`, add);
  if (blank(e.from)) add(`${field}.dal`, `${label}: manca l'inizio dell'attività`);
  else if (from && e.from! > opts.today) add(`${field}.dal`, `${label}: inizio non dopo oggi`);
  const to = checkDate(e.to, `${field}.al`, `${label}, fine dell'attività`, add);
  if (opts.endRequired && blank(e.to)) add(`${field}.al`, `${label}: manca la fine dell'attività`);
  if (from && to && e.to! < e.from!) add(`${field}.al`, `${label}: la fine non prima dell'inizio`);
  if (to && e.to! > opts.today) add(`${field}.al`, `${label}: fine non dopo oggi`);
  if (blank(e.istatCode)) add(`${field}.comune`, `${label}: manca il comune`);
  else if (!WORK_INJURY_PATTERNS.istat.test(e.istatCode!.trim()))
    add(`${field}.comune`, `${label}: il codice ISTAT del comune ha sei cifre`);
  if (!blank(e.postalCode) && !WORK_INJURY_PATTERNS.postalCode.test(e.postalCode!.trim()))
    add(`${field}.cap`, `${label}: il CAP ha cinque cifre`);
  if (!blank(e.number) && !WORK_INJURY_PATTERNS.houseNumber.test(e.number!.trim()))
    add(`${field}.civico`, `${label}: civico di 1–5 caratteri fra lettere, cifre, «/», «.» e «-»`);
  checkText(e.street, `${field}.indirizzo`, `${label}, indirizzo`, add);
  if (!e.sector || !(WORK_SECTORS as readonly string[]).includes(e.sector))
    add(`${field}.settore`, `${label}: manca il settore lavorativo`);
  if (blank(e.subsector)) add(`${field}.sottosettore`, `${label}: manca il sotto-settore`);
  checkText(e.subsector, `${field}.sottosettore`, `${label}, sotto-settore`, add);
  if (blank(e.task))
    add(`${field}.mansione`, `${label}: manca l'attività lavorativa o la mansione`);
  checkText(e.task, `${field}.mansione`, `${label}, mansione`, add);
}

/**
 * I controlli di forma del certificato, dalle regole del manuale V1.1 (§ 4.1–4.5: «tutti i campi,
 * dove non esplicitamente indicato, sono obbligatori») e del Mod. 5 SS bis. Restano del servizio
 * dell'INAIL quelli che chiedono le sue tabelle (professioni ISTAT, sotto-settori, malattie fuori
 * dall'elenco).
 */
export function checkOccupationalDisease(
  c: OccupationalDiseaseInput,
  ctx: { today: string },
): WorkInjuryIssue[] {
  const issues: WorkInjuryIssue[] = [];
  const add: IssueSink = (field, message) => issues.push({ field, message });

  checkInailDoctor(c.doctor, add);

  // Dati del certificato.
  if (!(OCCUPATIONAL_DISEASE_TYPES as readonly string[]).includes(c.type))
    add(
      'tipoCertificato',
      'Tipo di certificato: primo, continuativo, definitivo o riammissione in temporanea',
    );
  const issued = checkDate(c.issueDate, 'dataRilascio', 'Data del rilascio', add);
  if (blank(c.issueDate)) add('dataRilascio', 'Manca la data del rilascio');
  else if (issued && c.issueDate > ctx.today)
    add('dataRilascio', 'Data del rilascio: non dopo oggi');
  if (blank(c.issueIstat)) add('comuneRilascio', 'Manca il comune del rilascio');
  else if (!WORK_INJURY_PATTERNS.istat.test(c.issueIstat.trim()))
    add('comuneRilascio', 'Comune del rilascio: il codice ISTAT ha sei cifre');

  // Morte e autopsia (manuale V1.1, § 4.3.1).
  const death = checkDate(c.deathDate, 'dataDecesso', 'Data della morte', add);
  if (death && c.deathDate! > ctx.today) add('dataDecesso', 'Data della morte: non dopo oggi');
  if (death && issued && c.deathDate! > c.issueDate)
    add('dataDecesso', 'Data della morte: non dopo il rilascio del certificato');
  if (c.autopsy && !death)
    add('autopsiaGiudiziaria', 'Disposizione dell’autopsia: solo con la data della morte');

  // Anamnesi lavorativa.
  const w = c.work;
  if (!w || typeof w.currentlyWorking !== 'boolean')
    add('lavoro.attualita', 'Manca se il lavoratore è attualmente in attività');
  if (!(INSURED_KINDS as readonly string[]).includes(w?.insuredKind))
    add('lavoro.assicurato', 'Assicurato: dipendente, autonomo o altro');
  if (w?.insuredKind === 'altro' && blank(w.insuredOther))
    add('lavoro.assicuratoAltro', 'Assicurato «altro»: manca che cosa');
  checkText(w?.insuredOther, 'lavoro.assicuratoAltro', 'Assicurato, altro', add);
  checkEmployer(
    w?.last,
    'lavoro.ultimo',
    'Ultimo datore di lavoro',
    { endRequired: w?.currentlyWorking === false, today: ctx.today },
    add,
  );
  const wp = w?.workplace;
  if (wp) {
    if (!blank(wp.istatCode) && !WORK_INJURY_PATTERNS.istat.test(wp.istatCode!.trim()))
      add('lavoro.luogo.comune', 'Luogo di lavoro abituale: il codice ISTAT ha sei cifre');
    if (!blank(wp.postalCode) && !WORK_INJURY_PATTERNS.postalCode.test(wp.postalCode!.trim()))
      add('lavoro.luogo.cap', 'Luogo di lavoro abituale: il CAP ha cinque cifre');
    if (!blank(wp.asl) && !WORK_INJURY_PATTERNS.asl.test(wp.asl!.trim()))
      add('lavoro.luogo.asl', 'Luogo di lavoro abituale: l’ASL ha due lettere e tre cifre');
    checkText(wp.street, 'lavoro.luogo.indirizzo', 'Luogo di lavoro abituale, indirizzo', add);
  }
  if (w && !w.lastIsCausing)
    checkEmployer(
      w.causing,
      'lavoro.causa',
      'Datore di lavoro dell’attività che ha causato la malattia',
      { endRequired: false, today: ctx.today },
      add,
    );
  if (w?.otherCompany) {
    if (blank(w.otherCompany.name))
      add('lavoro.altraAzienda.denominazione', 'Altra azienda: manca il nome o la ragione sociale');
    if (
      !blank(w.otherCompany.istatCode) &&
      !WORK_INJURY_PATTERNS.istat.test(w.otherCompany.istatCode!.trim())
    )
      add('lavoro.altraAzienda.comune', 'Altra azienda: il codice ISTAT ha sei cifre');
    if (
      !blank(w.otherCompany.postalCode) &&
      !WORK_INJURY_PATTERNS.postalCode.test(w.otherCompany.postalCode!.trim())
    )
      add('lavoro.altraAzienda.cap', 'Altra azienda: il CAP ha cinque cifre');
  }
  if (blank(w?.risk)) add('lavoro.rischio', 'Manca il rischio: agente, lavorazione o esposizione');
  checkText(w?.risk, 'lavoro.rischio', 'Rischio', add);
  if (w?.riskList && !(OCCUPATIONAL_DISEASE_LISTS as readonly string[]).includes(w.riskList))
    add('lavoro.rischioLista', 'Lista del rischio: I, II o III');
  const previous = w?.previous ?? [];
  if (previous.length > OCCUPATIONAL_DISEASE_MAX_PREVIOUS)
    add('lavoro.precedenti', `Attività precedenti: al più ${OCCUPATIONAL_DISEASE_MAX_PREVIOUS}`);
  previous.forEach((p, i) => {
    const field = `lavoro.precedenti[${i}]`;
    const label = `Attività precedente ${i + 1}`;
    if (blank(p.employer)) add(`${field}.datore`, `${label}: manca il datore di lavoro`);
    for (const [v, k, l] of [
      [p.from, 'da', 'inizio'],
      [p.to, 'a', 'fine'],
    ] as const)
      if (!blank(v) && !isoMonth.test(v!)) add(`${field}.${k}`, `${label}: ${l} come mese e anno`);
    if (p.from && p.to && isoMonth.test(p.from) && isoMonth.test(p.to) && p.to < p.from)
      add(`${field}.a`, `${label}: la fine non prima dell’inizio`);
    for (const v of [p.employer, p.town, p.sector, p.risk, p.task]) checkText(v, field, label, add);
  });

  // Malattie (manuale V1.1, § 4.3): da 1 a 10, dello stesso rischio.
  const diseases = c.diseases ?? [];
  if (!diseases.length) add('diagnosi', 'Manca la malattia');
  if (diseases.length > OCCUPATIONAL_DISEASE_MAX_DISEASES)
    add('diagnosi', `Al più ${OCCUPATIONAL_DISEASE_MAX_DISEASES} malattie dello stesso rischio`);
  diseases.forEach((d, i) => {
    const field = `diagnosi[${i}]`;
    const label = diseases.length > 1 ? `Malattia ${i + 1}` : 'Malattia';
    if (blank(d.description)) add(`${field}.descMalattia`, `${label}: manca la descrizione`);
    checkText(d.description, `${field}.descMalattia`, label, add);
    if (d.inList) {
      if (!d.list || !(OCCUPATIONAL_DISEASE_LISTS as readonly string[]).includes(d.list))
        add(`${field}.lista`, `${label}: manca la lista dell’elenco`);
      const code = d.code?.trim() ?? '';
      const m = OCCUPATIONAL_DISEASE_CODE_PATTERN.exec(code);
      if (!code)
        add(`${field}.codMalattia`, `${label}: manca il codice identificativo dell’elenco`);
      else if (!m)
        add(
          `${field}.codMalattia`,
          `${label}: codice identificativo come lista, gruppo e agente (I.2.04.)`,
        );
      else if (d.list && m[1] !== d.list)
        add(
          `${field}.codMalattia`,
          `${label}: il codice ${code} è della lista ${m[1]}, non della ${d.list}`,
        );
    } else if (d.list || !blank(d.code))
      add(`${field}.codMalattia`, `${label}: lista e codice solo per una malattia dell’elenco`);
    if (!blank(d.icd10) && !ICD10_TEXT_PATTERN.test(d.icd10!.trim()))
      add(`${field}.codIcdx`, `${label}: codice ICD-10 non valido (per esempio J63.8)`);
    const first = checkDate(
      d.firstDiagnosisDate,
      `${field}.dataDiagnosi`,
      `${label}, data della prima diagnosi`,
      add,
    );
    if (blank(d.firstDiagnosisDate))
      add(`${field}.dataDiagnosi`, `${label}: manca la data della prima diagnosi`);
    else if (first && issued && d.firstDiagnosisDate > c.issueDate)
      add(
        `${field}.dataDiagnosi`,
        `${label}: la prima diagnosi non dopo il rilascio del certificato`,
      );
  });

  // Prognosi (manuale V1.1, § 4.3.1): con la morte non si indica.
  const p: WorkInjuryPrognosis = c.prognosis ?? { kind: 'none' };
  if (death && p.kind !== 'none')
    add('prognosi', 'Con la morte causata dalla malattia la prognosi non si indica');
  if (!death && p.kind === 'none')
    add('prognosi', 'Manca la prognosi: con prognosi, riservata o senza prognosi');
  if (p.kind === 'normal' || p.kind === 'reserved') {
    const start = checkDate(p.start, 'prognosiDal', 'Inizio dell’inabilità', add);
    if (blank(p.start)) add('prognosiDal', 'Manca l’inizio dell’inabilità al lavoro');
    if (p.kind === 'normal') {
      const end = checkDate(p.end, 'prognosiAl', 'Fine dell’inabilità', add);
      if (blank(p.end))
        add('prognosiAl', 'Manca la fine dell’inabilità al lavoro («fino a tutto il»)');
      if (start && end && p.end! < p.start!)
        add('prognosiAl', 'Fine dell’inabilità: non prima dell’inizio');
    }
  }
  // Data di abbandono del lavoro: obbligatoria senza la morte, con prognosi o riservata.
  const left = checkDate(
    c.leftWorkDate,
    'lavoro.dataAbbandonoLavoro',
    'Data di abbandono del lavoro',
    add,
  );
  if (!death && (p.kind === 'normal' || p.kind === 'reserved') && blank(c.leftWorkDate))
    add(
      'lavoro.dataAbbandonoLavoro',
      'Manca la data di abbandono del lavoro (obbligatoria con la prognosi)',
    );
  if (left && c.leftWorkDate! > ctx.today)
    add('lavoro.dataAbbandonoLavoro', 'Data di abbandono del lavoro: non dopo oggi');

  // Anamnesi ed esame.
  const a = c.anamnesis ?? {};
  if (a.priorSequelae && blank(a.priorSequelaeNotes))
    add('esitiDiAltreLesioniDesc', 'Postumi di altre lesioni o malattie: mancano quali');
  for (const [v, field, label] of [
    [a.remote, 'anamnesiRemota', 'Anamnesi patologica remota'],
    [a.priorSequelaeNotes, 'esitiDiAltreLesioniDesc', 'Postumi di altre lesioni o malattie'],
    [a.otherInvalidity, 'invaliditaRiconosciuteDesc', 'Invalidità, altro'],
    [a.recent, 'anamnesiProssima', 'Anamnesi patologica prossima'],
    [c.objectiveExam, 'esameObiettivo', 'Esame obiettivo'],
    [c.specialistExams, 'accertamenti', 'Accertamenti specialistici'],
    [c.therapy, 'terapia', 'Terapia'],
    [c.hospital, 'strutturaRicovero', 'Ricovero ospedaliero'],
    [c.doctorNotes, 'osservazioni', 'Osservazioni del medico'],
  ] as const)
    checkText(v, field, label, add);
  if (blank(c.objectiveExam) && !death)
    add('esameObiettivo', 'Manca l’esame obiettivo, con particolare riferimento alla malattia');

  checkInailWorker(c.worker, add);
  return issues;
}

/**
 * I controlli che chiedono le tabelle dell'INAIL, come per l'infortunio: comune del rilascio fra
 * quelli del foglio ISTAT_ASL, lavoratore (nascita, cittadinanza, ASL e CAP dei suoi indirizzi),
 * comuni, ASL e CAP dei datori di lavoro e del luogo di lavoro abituale.
 */
export function checkOccupationalDiseaseTables(
  c: OccupationalDiseaseInput,
  t: WorkInjuryTables,
): WorkInjuryIssue[] {
  const issues: WorkInjuryIssue[] = [];
  const add: IssueSink = (field, message) => issues.push({ field, message });
  const istat = c.issueIstat?.trim() ?? '';
  if (WORK_INJURY_PATTERNS.istat.test(istat) && !t.aslCodes(istat).length)
    add(
      'comuneRilascio',
      'Comune del rilascio: il codice ISTAT non è fra i comuni dell’INAIL (foglio ISTAT_ASL)',
    );
  checkInailWorkerTables(c.worker, t, add);
  const w = c.work;
  if (w?.last) checkInailEmployerPlace(w.last, 'lavoro.ultimo', 'Ultimo datore di lavoro', t, add);
  if (w?.workplace)
    checkInailEmployerPlace(w.workplace, 'lavoro.luogo', 'Luogo di lavoro abituale', t, add);
  if (w && !w.lastIsCausing && w.causing)
    checkInailEmployerPlace(
      w.causing,
      'lavoro.causa',
      'Datore di lavoro dell’attività che ha causato la malattia',
      t,
      add,
    );
  if (w?.otherCompany)
    checkInailEmployerPlace(w.otherCompany, 'lavoro.altraAzienda', 'Altra azienda', t, add);
  return issues;
}

/**
 * Termine: le 24 del giorno dopo la prima assistenza, come per l'infortunio (circolari INAIL n. 10
 * del 21/03/2016 e n. 25 del 14/06/2022: «contestualmente alla sua compilazione»). Il giorno della
 * prima assistenza è quello del rilascio. Ultimo giorno utile, compreso.
 */
export function occupationalDiseaseDeadline(issueDate: string): string {
  return workInjuryDeadline(issueDate);
}

/** Con almeno una malattia dell'elenco c'è la denuncia dell'art. 139 all'ASL e all'Ispettorato. */
export function art139Due(c: Pick<OccupationalDiseaseInput, 'diseases'>): boolean {
  return (c.diseases ?? []).some((d) => d.inList);
}

/**
 * Ciclo del certificato nel programma: bozza; inviato quando il medico registra il numero che il
 * servizio online dell'INAIL gli ha dato; una bozza mai inviata si scarta con il motivo. L'INAIL
 * non permette di modificare un certificato inviato (manuale V1.1, § 4.5.3).
 */
export const OCCUPATIONAL_DISEASE_STATUSES = ['draft', 'sent', 'discarded'] as const;
export type OccupationalDiseaseStatus = (typeof OCCUPATIONAL_DISEASE_STATUSES)[number];
export const OCCUPATIONAL_DISEASE_STATUS_LABELS: Record<OccupationalDiseaseStatus, string> = {
  draft: 'Bozza',
  sent: 'Inviato',
  discarded: 'Scartato',
};

export type OccupationalDiseaseEvent = 'edit' | 'record_protocol' | 'discard' | 'record_art139';

export type OccupationalDiseaseTransition =
  { ok: true; to: OccupationalDiseaseStatus } | { ok: false; reason: string };

export function occupationalDiseaseTransition(
  from: OccupationalDiseaseStatus,
  event: OccupationalDiseaseEvent,
  ctx: { art139Due?: boolean } = {},
): OccupationalDiseaseTransition {
  const ok = (to: OccupationalDiseaseStatus): OccupationalDiseaseTransition => ({ ok: true, to });
  const no = (reason: string): OccupationalDiseaseTransition => ({ ok: false, reason });
  switch (event) {
    case 'edit':
      return from === 'draft'
        ? ok('draft')
        : no('Un certificato inviato o scartato non si modifica');
    case 'record_protocol':
      return from === 'draft' ? ok('sent') : no('Il numero dell’INAIL si registra su una bozza');
    case 'discard':
      return from === 'draft' ? ok('discarded') : no('Un certificato inviato non si scarta');
    case 'record_art139':
      if (from !== 'sent')
        return no('La denuncia dell’art. 139 si registra dopo l’invio all’INAIL');
      return ctx.art139Due === false
        ? no('Nessuna malattia del certificato è nell’elenco dell’art. 139')
        : ok('sent');
  }
}
