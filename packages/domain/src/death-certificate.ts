import { instantOf, romeDay } from './infectious-disease';
import { ageAt } from './sick-leave';
import { hasInvalidXmlCharacter, type IssueSink, type WorkInjuryIssue } from './work-injury';

/**
 * Scheda di morte dell'ISTAT (D430): la denuncia della causa di morte che il medico fa al comune
 * per ogni persona da lui assistita, entro 24 ore dall'accertamento del decesso, sulla scheda
 * stabilita dal Ministero della sanità d'intesa con l'ISTAT (DPR 10/9/1990, n. 285, regolamento di
 * polizia mortuaria, art. 1). I modelli dell'ISTAT, edizione 2026: D4 per chi muore oltre il primo
 * anno di vita, D4bis nel primo anno. Il medico compila la parte A; la parte B la compila
 * l'ufficiale di stato civile. Il modello è ancora di carta (carta copiativa): la trasmissione al
 * Sistema TS del DM 1/4/2025 non è ancora partita (pagina dell'ISTAT del 6/10/2026), e le sue
 * specifiche (art. 9) non sono pubblicate.
 *
 * Il programma prepara i dati della parte A nell'ordine del modello, con i codici delle caselle,
 * li controlla con le istruzioni dell'ISTAT stampate sul retro dei modelli e registra la consegna.
 * Sono controlli di forma: le cause le scrive il medico (regola 3); il programma non le propone e
 * non le giudica.
 */

/** Il termine della denuncia: 24 ore dall'accertamento del decesso (DPR 285/1990, art. 1, c. 6). */
export const DEATH_DECLARATION_HOURS = 24;

/** L'edizione dei modelli dell'ISTAT a cui corrispondono codici e parole. */
export const DEATH_FORM_EDITION = '2026';

export const DEATH_FORMS = ['D4', 'D4bis'] as const;
export type DeathForm = (typeof DEATH_FORMS)[number];
export const DEATH_FORM_LABELS: Record<DeathForm, string> = {
  D4: 'ISTAT modello D4: scheda di morte oltre il 1° anno di vita',
  D4bis: 'ISTAT modello D4bis: scheda di morte nel 1° anno di vita',
};

/** Il modello: D4bis se nel giorno del decesso la persona non aveva compiuto un anno. */
export function deathFormFor(birthDate: string, deathDate: string): DeathForm {
  return ageAt(birthDate, deathDate) < 1 ? 'D4bis' : 'D4';
}

interface Choice {
  code: string;
  label: string;
  forms: readonly DeathForm[];
}
const BOTH: readonly DeathForm[] = ['D4', 'D4bis'];

/** Quesito 1, luogo del decesso, con i codici delle caselle dei due modelli. */
export const DEATH_PLACES: readonly Choice[] = [
  { code: '1', label: 'Abitazione', forms: BOTH },
  { code: '2', label: 'Istituto di cura (pubblico - privato - accreditato)', forms: BOTH },
  { code: '3', label: 'Hospice', forms: ['D4'] },
  { code: '4', label: 'Struttura residenziale o socio-assistenziale', forms: BOTH },
  { code: '5', label: 'Istituto di pena', forms: ['D4'] },
  { code: '9', label: 'Altro', forms: BOTH },
];

/** Quesito 3 del D4: stato di gravidanza negli ultimi 12 mesi, per le decedute in età fertile. */
export const PREGNANCY_STATES: readonly Choice[] = [
  { code: '1', label: 'Nessuna gravidanza', forms: ['D4'] },
  { code: '2', label: 'Morte in gravidanza', forms: ['D4'] },
  { code: '3', label: 'Morte entro 42 giorni dall’esito della gravidanza', forms: ['D4'] },
  { code: '4', label: 'Morte tra 43 giorni e 1 anno dall’esito della gravidanza', forms: ['D4'] },
  { code: '5', label: 'Informazione sconosciuta', forms: ['D4'] },
];

/** Quesito 6, modalità del traumatismo o dell'avvelenamento: nel D4bis niente suicidio. */
export const INJURY_MANNERS: readonly Choice[] = [
  { code: '1', label: 'Accidentale (include incidenti da trasporto)', forms: BOTH },
  { code: '2', label: 'Suicidio', forms: ['D4'] },
  { code: '3', label: 'Omicidio', forms: BOTH },
];

/** Quesito 7.2, ruolo della vittima di un incidente da trasporto. */
export const VICTIM_ROLES: readonly Choice[] = [
  { code: '1', label: 'Pedone', forms: BOTH },
  { code: '2', label: 'Guidatore', forms: ['D4'] },
  { code: '3', label: 'Passeggero', forms: BOTH },
  { code: '4', label: 'Persona intenta nel salire o nello scendere dal veicolo', forms: ['D4'] },
];
/** Nel D4bis il pedone è «in passeggino, in braccio, ecc.». */
export const INFANT_PEDESTRIAN_LABEL = 'Pedone (in passeggino, in braccio, ecc.)';

/** Quesito 9, luogo dell'evento: uguale nei due modelli. */
export const EVENT_PLACES: readonly Choice[] = [
  { code: '1', label: 'Casa', forms: BOTH },
  { code: '2', label: 'Istituzione collettiva', forms: BOTH },
  { code: '3', label: 'Scuola, istituzioni della pubblica amministrazione', forms: BOTH },
  { code: '4', label: 'Luogo dedicato ad attività sportive', forms: BOTH },
  { code: '5', label: 'Strade e vie', forms: BOTH },
  { code: '6', label: 'Luogo di commercio e servizio', forms: BOTH },
  { code: '7', label: 'Area industriale e di costruzione', forms: BOTH },
  { code: '8', label: 'Azienda agricola', forms: BOTH },
  { code: '9', label: 'Altri luoghi', forms: BOTH },
];

/** La qualifica di chi compila, in fondo alla parte A. */
export const CERTIFIER_ROLES: readonly Choice[] = [
  { code: '1', label: 'MMG o PLS', forms: BOTH },
  { code: '2', label: 'Necroscopo', forms: BOTH },
  { code: '3', label: 'Medico ospedaliero', forms: BOTH },
  { code: '4', label: 'Medico legale', forms: BOTH },
  { code: '5', label: 'Altro medico', forms: BOTH },
];

/** Le scelte di un quesito che valgono per il modello. */
export function choicesFor(list: readonly Choice[], form: DeathForm): Choice[] {
  return list.filter((c) => c.forms.includes(form));
}

export const DURATION_UNITS = ['anni', 'mesi', 'giorni', 'ore'] as const;
export type DurationUnit = (typeof DURATION_UNITS)[number];
/** Il tempo fra l'insorgenza e la morte: anni, mesi o giorni nel D4; mesi, giorni od ore nel D4bis. */
export const DURATION_UNITS_BY_FORM: Record<DeathForm, readonly DurationUnit[]> = {
  D4: ['anni', 'mesi', 'giorni'],
  D4bis: ['mesi', 'giorni', 'ore'],
};

/** L'età nel D4bis, con la casella dell'unità: ore 1, giorni 2, mesi 3. */
export const INFANT_AGE_UNITS = ['ore', 'giorni', 'mesi'] as const;
export type InfantAgeUnit = (typeof INFANT_AGE_UNITS)[number];
export const INFANT_AGE_UNIT_CODES: Record<InfantAgeUnit, string> = {
  ore: '1',
  giorni: '2',
  mesi: '3',
};
/**
 * Come si esprime l'età nel primo anno (istruzioni della parte B, quesito 4): fino a 23 ore
 * compiute le ore, da 24 ore a 29 giorni compiuti i giorni, da 30 giorni compiuti i mesi.
 */
const INFANT_AGE_RANGES: Record<InfantAgeUnit, [number, number]> = {
  ore: [0, 23],
  giorni: [1, 29],
  mesi: [1, 11],
};

/** Una riga del quesito 4: la causa e il tempo fra la sua insorgenza e la morte. */
export interface DeathCause {
  text: string | null;
  duration: number | null;
  unit: DurationUnit | null;
}

/** Le righe della parte I (la sequenza) e della parte II (gli altri stati morbosi). */
export const SEQUENCE_ROWS = 4;
export const CONTRIBUTING_ROWS = 3;

export interface DeathCertificateInput {
  /** La persona deceduta, dalla cartella. */
  deceased: {
    lastName: string | null;
    firstName: string | null;
    sex: 'M' | 'F' | null;
    birthDate: string | null;
  };
  /** Il giorno del decesso: decide il modello e l'età. */
  deathDate: string | null;
  /** Quando è stato accertato il decesso (istante ISO): da qui le 24 ore. */
  ascertainedAt: string | null;
  /** Solo D4bis: l'età compiuta con l'unità del modello, scritta dal medico. */
  infantAge: { value: number | null; unit: InfantAgeUnit | null };
  /** Quesito 1: luogo e territorio del decesso. */
  place: {
    code: string | null;
    other: string | null;
    municipality: string | null;
    province: string | null;
    aslCode: string | null;
  };
  /** Quesito 2: è stato richiesto il riscontro diagnostico? */
  diagnosticCheck: boolean | null;
  /** Quesito 3 del D4. */
  pregnancy: string | null;
  /** Quesito 3 del D4bis. */
  infant: {
    birthWeightGrams: number | null;
    gestationalWeeks: number | null;
    /** Il numero di precedenti nati vivi e nati morti della madre. */
    parity: number | null;
    motherAge: number | null;
  };
  /** Quesito 4, parte I: riga 1 la causa iniziale, l'ultima usata la causa terminale. */
  sequence: DeathCause[];
  /** Quesito 4, parte II: al massimo tre altri stati morbosi rilevanti. */
  contributing: DeathCause[];
  /** Quesiti da 5 a 9, se nella parte I c'è un traumatismo o un avvelenamento. */
  injury: {
    present: boolean | null;
    /** 5: l'evento (nel D4bis la circostanza) che ha dato origine al traumatismo. */
    event: string | null;
    /** 6: la modalità. */
    manner: string | null;
    /** 6.1, solo D4 e solo se accidentale: infortunio sul lavoro. */
    atWork: boolean | null;
    /** 7: c'è un incidente da trasporto. */
    transport: boolean | null;
    /** 7.1 mezzo di trasporto della vittima. */
    vehicle: string | null;
    /** 7.2 ruolo della vittima. */
    role: string | null;
    /** 7.3 tipo di incidente. */
    accidentType: string | null;
    /** 7.4 oggetto dello scontro, o veicolo dell'investimento. */
    counterpart: string | null;
    /** 8: data e orario (hh:mm) dell'evento. */
    date: string | null;
    time: string | null;
    /** 9: luogo dell'evento. */
    placeCode: string | null;
    placeOther: string | null;
  };
  /** Chi compila: la dichiarazione in fondo alla parte A. */
  doctor: {
    lastName: string | null;
    firstName: string | null;
    role: string | null;
    phone: string | null;
    date: string | null;
  };
}

const blank = (s: string | null | undefined) => !s || !s.trim();
const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const MIN_DATE = '1900-01-01';
/** Un minuto di tolleranza fra l'orologio della postazione e quello del servizio. */
const CLOCK_SLACK_MS = 60_000;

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

/** Un numero intero fra i limiti, come nelle caselle del modello. */
const wholeIn = (n: number | null, min: number, max: number) =>
  n !== null && Number.isInteger(n) && n >= min && n <= max;

/** I giorni di calendario fra due date. */
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);
}

/** I mesi compiuti fra due date, a calendario. */
function monthsBetween(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number) as [number, number, number];
  const [ty, tm, td] = to.split('-').map(Number) as [number, number, number];
  return (ty - fy) * 12 + (tm - fm) - (td < fd ? 1 : 0);
}

/** Il termine: l'accertamento più 24 ore; null se l'accertamento manca o non è valido. */
export function deathDeclarationDeadline(ascertainedAt: string | null | undefined): string | null {
  const at = instantOf(ascertainedAt);
  return Number.isNaN(at) ? null : new Date(at + DEATH_DECLARATION_HOURS * 3_600_000).toISOString();
}

/** A che punto è il termine a un istante: in tempo, scaduto, da stabilire. */
export function deathDeclarationState(
  deadline: string | null,
  at: Date,
): 'in_time' | 'late' | 'unknown' {
  if (!deadline) return 'unknown';
  return at.getTime() > Date.parse(deadline) ? 'late' : 'in_time';
}

/** Un tempo approssimato in giorni, per confrontare le righe della sequenza. */
const UNIT_DAYS: Record<DurationUnit, number> = { anni: 365, mesi: 30, giorni: 1, ore: 1 / 24 };

export interface DeathCertificateCheck {
  /** Il modello che vale, se si sa. */
  form: DeathForm | null;
  /** Gli anni compiuti nel D4, dalle date. */
  ageYears: number | null;
  /** Da correggere prima di registrare la consegna. */
  problems: WorkInjuryIssue[];
  /** Da guardare: la scheda si consegna lo stesso. */
  warnings: WorkInjuryIssue[];
}

/** Una riga riempita: c'è la causa o c'è il tempo. */
const filled = (r: DeathCause | undefined) =>
  !!r && (!blank(r.text) || r.duration !== null || r.unit !== null);

/**
 * I controlli di forma della parte A, con le istruzioni dell'ISTAT sul retro dei modelli 2026: i
 * campi del medico, le righe della sequenza compilate di seguito dalla prima, il tempo in ogni riga
 * («NON LASCIARE IN BIANCO»), i quesiti da 5 a 9 se c'è un traumatismo o un avvelenamento. Le
 * durate dalla più remota alla più recente sono un avviso: sono approssimative.
 */
export function checkDeathCertificate(
  c: DeathCertificateInput,
  ctx: { now: Date; registryDeathDate?: string | null },
): DeathCertificateCheck {
  const problems: WorkInjuryIssue[] = [];
  const warnings: WorkInjuryIssue[] = [];
  const add: IssueSink = (field, message) => problems.push({ field, message });
  const warn: IssueSink = (field, message) => warnings.push({ field, message });
  const today = romeDay(ctx.now);
  const text = (field: string, label: string, value: string | null) => {
    if (blank(value)) add(field, `Manca ${label}`);
    else if (hasInvalidXmlCharacter(value!))
      add(
        field,
        `${label.charAt(0).toUpperCase()}${label.slice(1)}: contiene un carattere non ammesso`,
      );
  };

  const d = c.deceased;
  if (blank(d.lastName)) add('deceduto.cognome', 'Persona deceduta: manca il cognome');
  if (blank(d.firstName)) add('deceduto.nome', 'Persona deceduta: manca il nome');
  if (d.sex !== 'M' && d.sex !== 'F') add('deceduto.sesso', 'Persona deceduta: manca il sesso');
  const birthOk = checkDay(d.birthDate, 'deceduto.nascita', 'Data di nascita', add);

  let deathOk = checkDay(c.deathDate, 'decesso.data', 'Data del decesso', add);
  if (deathOk && c.deathDate! > today) {
    add('decesso.data', 'Data del decesso: non dopo oggi');
    deathOk = false;
  }
  if (deathOk && birthOk && c.deathDate! < d.birthDate!) {
    add('decesso.data', 'Data del decesso: non prima della nascita');
    deathOk = false;
  }
  if (deathOk && ctx.registryDeathDate && ctx.registryDeathDate !== c.deathDate)
    warn('decesso.data', 'La data del decesso è diversa da quella dell’anagrafica');

  const ascertained = instantOf(c.ascertainedAt);
  if (blank(c.ascertainedAt))
    add('decesso.accertamento', 'Manca quando è stato accertato il decesso');
  else if (Number.isNaN(ascertained))
    add('decesso.accertamento', 'Accertamento del decesso: data e ora non valide');
  else {
    if (ascertained > ctx.now.getTime() + CLOCK_SLACK_MS)
      add('decesso.accertamento', 'Accertamento del decesso: non dopo adesso');
    if (deathOk && romeDay(ascertained) < c.deathDate!)
      add('decesso.accertamento', 'Accertamento del decesso: non prima del giorno del decesso');
    const by = deathDeclarationDeadline(c.ascertainedAt);
    if (by && deathDeclarationState(by, ctx.now) === 'late')
      warn(
        'decesso.accertamento',
        'Sono passate più di 24 ore dall’accertamento: la scheda va consegnata subito (DPR 285/1990, art. 1, c. 6)',
      );
  }

  const form = deathOk && birthOk ? deathFormFor(d.birthDate!, c.deathDate!) : null;
  const ageYears = form === 'D4' ? ageAt(d.birthDate!, c.deathDate!) : null;
  if (!form)
    add('modello', 'Il modello D4 o D4bis si sceglie con la data di nascita e del decesso');

  // L'età nel D4bis: il medico la scrive con l'unità; le date ne danno un controllo largo, perché
  // le ore della nascita e del decesso il programma non le sa.
  if (form === 'D4bis') {
    const { value, unit } = c.infantAge;
    if (!unit) add('eta.unita', 'Età compiuta: manca l’unità (ore, giorni o mesi)');
    if (value === null) add('eta.valore', 'Manca l’età compiuta');
    else if (unit && !wholeIn(value, ...INFANT_AGE_RANGES[unit])) {
      const [min, max] = INFANT_AGE_RANGES[unit];
      add('eta.valore', `Età compiuta: in ${unit} va da ${min} a ${max}`);
    } else if (unit) {
      const days = daysBetween(d.birthDate!, c.deathDate!);
      const months = monthsBetween(d.birthDate!, c.deathDate!);
      const fits =
        unit === 'ore'
          ? days <= 1
          : unit === 'giorni'
            ? days === value || days === value + 1
            : months === value || months === value + 1;
      if (!fits)
        warn(
          'eta.valore',
          `Età compiuta: le date dicono ${days} giorni fra la nascita e il decesso`,
        );
    }
  }

  const p = c.place;
  const placeCodes = form ? choicesFor(DEATH_PLACES, form).map((x) => x.code) : [];
  if (!p.code) add('luogo.codice', 'Quesito 1: manca il luogo del decesso');
  else if (form && !placeCodes.includes(p.code))
    add('luogo.codice', 'Quesito 1: il luogo non è fra quelli del modello');
  if (p.code === '9') text('luogo.altro', 'quale altro luogo del decesso', p.other);
  text('luogo.comune', 'il comune del decesso', p.municipality);
  if (blank(p.province)) add('luogo.provincia', 'Manca la provincia del decesso');
  else if (!/^[A-Z]{2}$/.test(p.province!))
    add('luogo.provincia', 'Provincia del decesso: la sigla di due lettere');
  if (blank(p.aslCode)) add('luogo.asl', 'Manca il codice dell’ASL del decesso');
  else if (!/^\d{3}$/.test(p.aslCode!)) add('luogo.asl', 'Codice dell’ASL del decesso: tre cifre');

  if (c.diagnosticCheck === null)
    add('riscontro', 'Quesito 2: dire se è stato richiesto il riscontro diagnostico');

  if (c.pregnancy !== null) {
    if (form === 'D4bis')
      add('gravidanza', 'Quesito 3: lo stato di gravidanza è solo nel modello D4');
    else if (d.sex !== 'F')
      add('gravidanza', 'Quesito 3: lo stato di gravidanza è per le decedute');
    else if (!PREGNANCY_STATES.some((x) => x.code === c.pregnancy))
      add('gravidanza', 'Quesito 3: risposta non fra quelle del modello');
  }

  if (form === 'D4bis') {
    const i = c.infant;
    const need = (v: number | null, field: string, label: string, min: number, max: number) => {
      if (v === null) add(field, `Quesito 3: manca ${label}`);
      else if (!wholeIn(v, min, max)) add(field, `Quesito 3: ${label} va da ${min} a ${max}`);
    };
    need(i.birthWeightGrams, 'neonato.peso', 'il peso alla nascita in grammi', 1, 9999);
    need(i.gestationalWeeks, 'neonato.settimane', 'l’età gestazionale in settimane', 1, 99);
    need(i.parity, 'neonato.parita', 'la parità', 0, 99);
    need(i.motherAge, 'neonato.madre', 'l’età della madre in anni', 1, 99);
  }

  // Quesito 4, parte I: le righe di seguito dalla prima, ognuna con il tempo.
  const units = form ? DURATION_UNITS_BY_FORM[form] : DURATION_UNITS;
  const cause = (r: DeathCause, field: string, name: string) => {
    if (blank(r.text)) add(`${field}.causa`, `${name}: c’è il tempo ma manca la causa`);
    else if (hasInvalidXmlCharacter(r.text!))
      add(`${field}.causa`, `${name}: contiene un carattere non ammesso`);
    if (r.duration === null || !r.unit)
      add(
        `${field}.tempo`,
        `${name}: manca il tempo fra l’insorgenza e la morte (anche approssimativo)`,
      );
    else if (!wholeIn(r.duration, 0, 99)) add(`${field}.tempo`, `${name}: il tempo va da 0 a 99`);
    else if (!units.includes(r.unit))
      add(`${field}.tempo`, `${name}: nel modello il tempo è in ${units.join(', ')}`);
  };
  const seq = c.sequence.slice(0, SEQUENCE_ROWS);
  if (!filled(seq[0]))
    add('parteI.1.causa', 'Quesito 4, parte I: manca la causa iniziale (riga 1)');
  let gap = false;
  seq.forEach((r, i) => {
    if (!filled(r)) {
      gap = true;
      return;
    }
    if (gap && i > 0)
      add(
        `parteI.${i + 1}.causa`,
        `Parte I, riga ${i + 1}: le righe si compilano di seguito, dalla 1`,
      );
    cause(r, `parteI.${i + 1}`, `Parte I, riga ${i + 1}`);
  });
  // Le durate dalla più remota (riga 1) alla più recente (ultima riga).
  const timed = seq
    .map((r, i) => ({ i, r }))
    .filter(
      ({ r }) =>
        filled(r) && r.unit !== null && units.includes(r.unit) && wholeIn(r.duration, 0, 99),
    );
  for (let k = 1; k < timed.length; k++) {
    const a = timed[k - 1]!;
    const b = timed[k]!;
    if (b.r.duration! * UNIT_DAYS[b.r.unit!] > a.r.duration! * UNIT_DAYS[a.r.unit!])
      warn(
        `parteI.${b.i + 1}.tempo`,
        `Parte I, riga ${b.i + 1}: il tempo è più lungo di quello della riga ${a.i + 1}; le durate vanno dalla più remota alla più recente`,
      );
  }
  c.contributing.slice(0, CONTRIBUTING_ROWS).forEach((r, i) => {
    if (filled(r)) cause(r, `parteII.${i + 1}`, `Parte II, riga ${i + 1}`);
  });
  if (c.sequence.slice(SEQUENCE_ROWS).some(filled))
    add('parteI', `Quesito 4, parte I: al massimo ${SEQUENCE_ROWS} righe`);
  if (c.contributing.slice(CONTRIBUTING_ROWS).some(filled))
    add('parteII', `Quesito 4, parte II: al massimo ${CONTRIBUTING_ROWS} righe`);

  // Quesiti da 5 a 9, se nella parte I c'è un traumatismo o un avvelenamento.
  const j = c.injury;
  if (j.present === null)
    add('trauma', 'Dire se nella parte I c’è un traumatismo o un avvelenamento (quesiti da 5 a 9)');
  if (j.present) {
    text('trauma.evento', 'il quesito 5, l’evento che ha dato origine al traumatismo', j.event);
    const manners = form ? choicesFor(INJURY_MANNERS, form).map((x) => x.code) : [];
    if (!j.manner) add('trauma.modalita', 'Quesito 6: manca la modalità');
    else if (form && !manners.includes(j.manner))
      add('trauma.modalita', 'Quesito 6: la modalità non è fra quelle del modello');
    if (form === 'D4' && j.manner === '1' && j.atWork === null)
      add('trauma.lavoro', 'Quesito 6.1: dire se è un infortunio sul lavoro');
    if (j.transport === null)
      add('trauma.trasporto', 'Quesito 7: dire se è un incidente da trasporto');
    if (j.transport) {
      text('trauma.mezzo', 'il quesito 7.1, il mezzo di trasporto della vittima', j.vehicle);
      const roles = form ? choicesFor(VICTIM_ROLES, form).map((x) => x.code) : [];
      if (!j.role) add('trauma.ruolo', 'Quesito 7.2: manca il ruolo della vittima');
      else if (form && !roles.includes(j.role))
        add('trauma.ruolo', 'Quesito 7.2: il ruolo non è fra quelli del modello');
      text('trauma.tipo', 'il quesito 7.3, il tipo di incidente', j.accidentType);
      if (!blank(j.counterpart) && hasInvalidXmlCharacter(j.counterpart!))
        add('trauma.oggetto', 'Quesito 7.4: contiene un carattere non ammesso');
    }
    if (checkDay(j.date, 'trauma.data', 'Data dell’evento', add)) {
      if (deathOk && j.date! > c.deathDate!)
        add('trauma.data', 'Data dell’evento: non dopo il decesso');
      if (birthOk && j.date! < d.birthDate!)
        add('trauma.data', 'Data dell’evento: non prima della nascita');
    }
    if (blank(j.time)) warn('trauma.ora', 'Quesito 8: manca l’orario dell’evento');
    else if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(j.time!))
      add('trauma.ora', 'Quesito 8: l’orario è hh:mm');
    if (!j.placeCode) add('trauma.luogo', 'Quesito 9: manca il luogo dell’evento');
    else if (!EVENT_PLACES.some((x) => x.code === j.placeCode))
      add('trauma.luogo', 'Quesito 9: il luogo non è fra quelli del modello');
    if (j.placeCode === '9')
      text('trauma.luogoAltro', 'quale altro luogo dell’evento', j.placeOther);
  }

  const m = c.doctor;
  if (blank(m.lastName)) add('medico.cognome', 'Medico: manca il cognome');
  if (blank(m.firstName)) add('medico.nome', 'Medico: manca il nome');
  if (!m.role) add('medico.qualifica', 'Manca la qualifica di chi compila (MMG o PLS, …)');
  else if (!CERTIFIER_ROLES.some((x) => x.code === m.role))
    add('medico.qualifica', 'Qualifica di chi compila: non fra quelle del modello');
  if (blank(m.phone))
    warn('medico.telefono', 'Manca il telefono: l’ISTAT lo chiede per i chiarimenti');
  if (checkDay(m.date, 'medico.data', 'Data della scheda', add)) {
    if (m.date! > today) add('medico.data', 'Data della scheda: non dopo oggi');
    if (deathOk && m.date! < c.deathDate!)
      add('medico.data', 'Data della scheda: non prima del decesso');
  }
  return { form, ageYears, problems, warnings };
}

/**
 * Ciclo della scheda nel programma: bozza; consegnata quando il medico registra quando e a chi;
 * una bozza mai consegnata si scarta con il motivo. Una scheda consegnata non si cambia: le
 * informazioni che arrivano dopo, per esempio da un riscontro diagnostico, si comunicano all'ASL
 * (istruzioni dell'ISTAT), e qui si registra la comunicazione.
 */
export const DEATH_CERTIFICATE_STATUSES = ['draft', 'delivered', 'discarded'] as const;
export type DeathCertificateStatus = (typeof DEATH_CERTIFICATE_STATUSES)[number];
export const DEATH_CERTIFICATE_STATUS_LABELS: Record<DeathCertificateStatus, string> = {
  draft: 'Da consegnare',
  delivered: 'Consegnata',
  discarded: 'Scartata',
};

export type DeathCertificateEvent = 'edit' | 'record_delivery' | 'discard' | 'notify_asl';
export type DeathCertificateTransition =
  { ok: true; to: DeathCertificateStatus } | { ok: false; reason: string };

export function deathCertificateTransition(
  from: DeathCertificateStatus,
  event: DeathCertificateEvent,
): DeathCertificateTransition {
  if (from === 'draft') {
    if (event === 'edit') return { ok: true, to: 'draft' };
    if (event === 'record_delivery') return { ok: true, to: 'delivered' };
    if (event === 'discard') return { ok: true, to: 'discarded' };
    return { ok: false, reason: 'La scheda non è ancora consegnata: si corregge la scheda' };
  }
  if (from === 'delivered') {
    if (event === 'notify_asl') return { ok: true, to: 'delivered' };
    return {
      ok: false,
      reason: 'Scheda già consegnata: non si cambia; le informazioni nuove si comunicano all’ASL',
    };
  }
  return { ok: false, reason: 'Scheda scartata: non si modifica' };
}
