/**
 * Glicemie del glucometro del paziente (D385, D424): i valori che il paziente porta, scritti sul suo
 * diario, letti sul glucometro o dal file che il glucometro esporta. Il programma li registra e li
 * mostra come sono: nessun allarme, nessuna banda, nessun colore, nessuna media né conteggio dei
 * valori «alti» o «bassi» (regola 3). Non entrano nei parametri, nel Profilo Sanitario Sintetico,
 * negli indicatori né nella gestione integrata (D416): li misura il paziente, con il suo strumento.
 *
 * Il modulo non importa niente: l'interfaccia lo legge senza zod.
 */

/** I momenti della giornata, come nel diario del paziente; l'ultimo per i valori del file. */
export const GLUCOSE_MOMENTS = [
  'prima_colazione',
  'dopo_colazione',
  'prima_pranzo',
  'dopo_pranzo',
  'prima_cena',
  'dopo_cena',
  'prima_di_dormire',
  'notte',
  'non_indicato',
] as const;
export type GlucoseMoment = (typeof GLUCOSE_MOMENTS)[number];
export const GLUCOSE_MOMENT_DB = {
  prima_colazione: 'before_breakfast',
  dopo_colazione: 'after_breakfast',
  prima_pranzo: 'before_lunch',
  dopo_pranzo: 'after_lunch',
  prima_cena: 'before_dinner',
  dopo_cena: 'after_dinner',
  prima_di_dormire: 'bedtime',
  notte: 'night',
  non_indicato: 'unspecified',
} as const satisfies Record<GlucoseMoment, string>;
export const GLUCOSE_MOMENT_LABELS: Record<GlucoseMoment, string> = {
  prima_colazione: 'Prima di colazione',
  dopo_colazione: 'Dopo colazione',
  prima_pranzo: 'Prima di pranzo',
  dopo_pranzo: 'Dopo pranzo',
  prima_cena: 'Prima di cena',
  dopo_cena: 'Dopo cena',
  prima_di_dormire: 'Prima di dormire',
  notte: 'Notte',
  non_indicato: 'Non indicato',
};
/** Le colonne della griglia: i momenti del diario, senza «Non indicato». */
export const GLUCOSE_GRID_MOMENTS = GLUCOSE_MOMENTS.filter((m) => m !== 'non_indicato');

/**
 * Le unità dei glucometri: mg/dL e mmol/L. Ogni valore tiene la sua, e il programma non converte:
 * una conversione sarebbe un calcolo sul valore (la glicemia dei parametri resta in mg/dL, D113).
 */
export const GLUCOSE_UNITS = ['mg/dL', 'mmol/L'] as const;
export type GlucoseUnit = (typeof GLUCOSE_UNITS)[number];

/** Da dove vengono i valori di una voce. */
export const GLUCOSE_SOURCES = ['diario', 'glucometro', 'file'] as const;
export type GlucoseSource = (typeof GLUCOSE_SOURCES)[number];
export const GLUCOSE_SOURCE_DB = {
  diario: 'diary',
  glucometro: 'device',
  file: 'file',
} as const satisfies Record<GlucoseSource, string>;
export const GLUCOSE_SOURCE_LABELS: Record<GlucoseSource, string> = {
  diario: 'Diario del paziente',
  glucometro: 'Letti sul glucometro',
  file: 'File del glucometro',
};

/**
 * Al più 1000 valori per voce, tutti nei 366 giorni fino alla data della voce: limiti tecnici,
 * perché una voce resti leggibile e un anno sbagliato non passi, non intervalli clinici (D424).
 */
export const GLUCOSE_MAX_READINGS = 1000;
export const GLUCOSE_MAX_DAYS = 366;
/** Il nome del glucometro, come lo scrive il medico: al più 200 caratteri. */
export const GLUCOSE_DEVICE_MAX = 200;

/** Un valore come lo scrive il medico o come lo legge il file. */
export interface GlucoseReading {
  /** Il giorno, AAAA-MM-GG. */
  on: string;
  /** L'ora, hh:mm, se c'è. */
  at: string | null;
  moment: GlucoseMoment;
  /** Il valore come testo: con la virgola o con il punto. */
  value: string;
  unit: GlucoseUnit;
}

const DAY_MS = 86_400_000;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const utc = (d: string) => Date.parse(`${d}T00:00:00Z`);
const isoOf = (t: number) => new Date(t).toISOString().slice(0, 10);
/** 2026-12-01 → 01/12/2026. */
const day = (iso: string) =>
  ISO_DAY.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : iso;
/** Il giorno ISO di anno, mese e giorno, se esiste. */
function isoFrom(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > new Date(Date.UTC(y, m, 0)).getUTCDate()) return null;
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * Valore di una glicemia, come controllo di forma e non come giudizio: in mg/dL un intero positivo
 * di al più tre cifre, in mmol/L un numero positivo con al più due cifre e un decimale. Restituisce
 * il numero con il punto, senza zeri inutili, o un messaggio.
 */
export function parseGlucose(
  text: string,
  unit: GlucoseUnit,
): { value: string } | { error: string } {
  const t = text.trim().replace(',', '.');
  if (unit === 'mg/dL') {
    if (!/^\d{1,3}$/.test(t) || Number(t) <= 0)
      return { error: 'Glicemia in mg/dL: un numero intero positivo, al più tre cifre' };
  } else if (!/^\d{1,2}(\.\d)?$/.test(t) || Number(t) <= 0)
    return { error: 'Glicemia in mmol/L: un numero positivo, al più due cifre e un decimale' };
  return { value: String(Number(t)) };
}

/** Dove sta un valore, per i messaggi: «del 01/12/2026 alle 07:30» o «del 01/12/2026, dopo pranzo». */
function place(r: GlucoseReading): string {
  return r.at
    ? `del ${day(r.on)} alle ${r.at}`
    : `del ${day(r.on)}, ${(GLUCOSE_MOMENT_LABELS[r.moment] ?? r.moment).toLowerCase()}`;
}

/**
 * Controlli formali di una voce di glicemie: almeno un valore e non oltre il limite; ogni valore
 * nel giorno della voce o nei 366 giorni prima, con l'ora scritta hh:mm e il valore nella forma
 * della sua unità; nessun valore ripetuto uguale (stesso giorno, ora, momento, valore e unità: una
 * riga copiata due volte). Ogni messaggio dice il primo valore che non va.
 */
export function checkGlucoseDiary(c: {
  on: string;
  readings: readonly GlucoseReading[];
}): string[] {
  const out: string[] = [];
  const add = (m: string) => {
    if (!out.includes(m)) out.push(m);
  };
  if (c.readings.length === 0) add('Glicemie: serve almeno un valore');
  if (c.readings.length > GLUCOSE_MAX_READINGS)
    add(`Glicemie: al più ${GLUCOSE_MAX_READINGS} valori per voce`);
  const first = ISO_DAY.test(c.on) ? isoOf(utc(c.on) - GLUCOSE_MAX_DAYS * DAY_MS) : null;
  const seen = new Set<string>();
  let after = false;
  let old = false;
  let time = false;
  let value = false;
  let repeated = false;
  for (const r of c.readings) {
    if (!after && r.on > c.on) {
      after = true;
      add(`Glicemie: il valore ${place(r)} viene dopo la data della voce`);
    }
    if (!old && first && r.on < first) {
      old = true;
      add(
        `Glicemie: i valori stanno nei ${GLUCOSE_MAX_DAYS} giorni fino alla data della voce, e quello ${place(r)} è più vecchio`,
      );
    }
    if (!time && r.at !== null && !TIME.test(r.at)) {
      time = true;
      add(`Glicemie: l’ora si scrive hh:mm (il valore del ${day(r.on)})`);
    }
    const v = parseGlucose(r.value, r.unit);
    if ('error' in v) {
      if (!value) {
        value = true;
        add(`${v.error} (il valore ${place(r)})`);
      }
      continue;
    }
    const key = [r.on, r.at ?? '', r.moment, v.value, r.unit].join('|');
    if (seen.has(key) && !repeated) {
      repeated = true;
      add(`Glicemie: il valore ${place(r)}, ${v.value.replace('.', ',')} ${r.unit}, è ripetuto`);
    }
    seen.add(key);
  }
  return out;
}

/** I valori in ordine: per giorno, poi per ora (senza ora dopo), poi per momento. */
export function sortGlucoseReadings<T extends GlucoseReading>(readings: readonly T[]): T[] {
  const order = (m: GlucoseMoment) => GLUCOSE_MOMENTS.indexOf(m);
  return [...readings].sort(
    (a, b) =>
      a.on.localeCompare(b.on) ||
      (a.at ?? '99:99').localeCompare(b.at ?? '99:99') ||
      order(a.moment) - order(b.moment),
  );
}

/**
 * Un valore in una riga, come lo scrive la cartella stampata e come lo legge l'importazione:
 * «01/12/2026 07:30 prima di colazione 112 mg/dL»; l'ora c'è solo se c'è.
 */
export function glucoseReadingText(r: GlucoseReading): string {
  return [
    day(r.on),
    r.at,
    (GLUCOSE_MOMENT_LABELS[r.moment] ?? r.moment).toLowerCase(),
    `${r.value.replace('.', ',')} ${r.unit}`,
  ]
    .filter(Boolean)
    .join(' ');
}

/** I valori di una voce in una riga, separati da «;». */
export function glucoseReadingsText(readings: readonly GlucoseReading[]): string {
  return readings.map(glucoseReadingText).join('; ');
}

const READING_TEXT =
  /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2})[:.](\d{2}))?\s+(.+?)\s+(\d+(?:[.,]\d+)?)\s*(mg\/dl|mmol\/l)$/i;

/**
 * I valori di una riga scritta da `glucoseReadingsText`. Un pezzo che non si legge ferma tutto, con
 * il suo numero: un valore perso in silenzio sarebbe un dato del paziente che manca.
 */
export function glucoseReadingsFromText(
  text: string,
): { readings: GlucoseReading[] } | { error: string } {
  const readings: GlucoseReading[] = [];
  const pieces = text
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const [i, piece] of pieces.entries()) {
    const m = READING_TEXT.exec(piece.replace(/\s+/g, ' '));
    const on = m ? isoFrom(Number(m[3]), Number(m[2]), Number(m[1])) : null;
    const label = m?.[6]!.toLowerCase();
    const moment = GLUCOSE_MOMENTS.find((k) => GLUCOSE_MOMENT_LABELS[k].toLowerCase() === label);
    const unit = GLUCOSE_UNITS.find((u) => u.toLowerCase() === m?.[8]!.toLowerCase());
    const hour = m?.[4] ? Number(m[4]) : null;
    if (!m || !on || !moment || !unit || (hour !== null && hour > 23) || Number(m[5] ?? 0) > 59)
      return {
        error: `Glicemie: il valore n. ${i + 1} («${piece}») non si legge; si scrive «gg/mm/aaaa hh:mm momento valore unità», per esempio «01/12/2026 07:30 prima di colazione 112 mg/dL», con l’ora facoltativa`,
      };
    readings.push({
      on,
      at: hour === null ? null : `${String(hour).padStart(2, '0')}:${m[5]}`,
      moment,
      value: m[7]!.replace(',', '.'),
      unit,
    });
  }
  return { readings };
}

/* File del glucometro -------------------------------------------------------------------------- */

/** I formati del giorno nei file dei glucometri; il primo è quello italiano. */
export const GLUCOSE_DAY_FORMATS = ['gg/mm/aaaa', 'gg/mm/aa', 'aaaa-mm-gg', 'mm/gg/aaaa'] as const;
export type GlucoseDayFormat = (typeof GLUCOSE_DAY_FORMATS)[number];

const DAY_PATTERNS: Record<GlucoseDayFormat, RegExp> = {
  'gg/mm/aaaa': /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?!\d)(.*)$/,
  'gg/mm/aa': /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2})(?!\d)(.*)$/,
  'aaaa-mm-gg': /^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})(?!\d)(.*)$/,
  'mm/gg/aaaa': /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?!\d)(.*)$/,
};

/**
 * Il giorno di una cella nel formato scelto, con quello che resta dopo (l'ora, se la cella ha anche
 * quella): «01/12/2026», «1.12.2026 07:30», «2026-12-01T07:30:00». Null se non è un giorno.
 */
export function glucoseDayFrom(
  cell: string,
  format: GlucoseDayFormat,
): { on: string; rest: string } | null {
  const m = DAY_PATTERNS[format].exec(cell.trim());
  if (!m) return null;
  const [a, b, c] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const on =
    format === 'gg/mm/aaaa'
      ? isoFrom(c, b, a)
      : format === 'gg/mm/aa'
        ? isoFrom(2000 + c, b, a)
        : format === 'aaaa-mm-gg'
          ? isoFrom(a, b, c)
          : isoFrom(c, a, b);
  const rest = m[4]!;
  // Dopo il giorno solo uno spazio o la «T» delle date ISO, poi l'ora: «01/12/20267» non è un giorno.
  if (!on || (rest && !/^[\sT]/.test(rest))) return null;
  return { on, rest: rest.replace(/^[\sT]+/, '').trim() };
}

/**
 * L'ora di una cella: «7:30», «07:30:15», «07.30», «7:30 PM». Vuota: nessuna ora; null se non si
 * legge.
 */
export function glucoseTimeFrom(cell: string): { at: string | null } | null {
  const t = cell.trim();
  if (!t) return { at: null };
  const m = /^(\d{1,2})[:.](\d{2})(?:[:.]\d{2}(?:\.\d+)?)?(?:\s*([ap])\.?\s*m\.?)?$/i.exec(t);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (m[3].toLowerCase() === 'p' ? 12 : 0);
  }
  if (h > 23 || min > 59) return null;
  return { at: `${String(h).padStart(2, '0')}:${m[2]}` };
}

/** Le colonne scelte per leggere i valori di un file. */
export interface GlucoseFileChoice {
  dayColumn: number;
  /** La colonna dell'ora; «giorno» se l'ora sta nella cella del giorno; null se non c'è. */
  timeColumn: number | 'giorno' | null;
  valueColumn: number;
  dayFormat: GlucoseDayFormat;
  unit: GlucoseUnit;
  /** Solo i valori da questo giorno a quello, se scelti. */
  from?: string | null;
  to?: string | null;
}

export interface GlucoseFileResult {
  readings: GlucoseReading[];
  /** Righe saltate: intestazioni, righe vuote, valori che non sono numeri («HI», «LO»). */
  skipped: number;
  /**
   * La prima riga saltata che sembrava un valore, con il suo numero nel file e il motivo, per
   * controllare le colonne.
   */
  firstProblem: { row: number; reason: string } | null;
  /** Valori fuori dal periodo scelto. */
  outside: number;
  /** Valori uguali a uno già letto (stesso giorno, ora e valore): una riga ripetuta nel file. */
  repeated: number;
}

/** Una cella con una cifra: una riga con una cifra nel giorno o nel valore sembrava un valore. */
const hasDigit = (s: string) => /\d/.test(s);

/**
 * I valori di un file del glucometro, dalle colonne scelte dal medico. Il momento non si ricava
 * dall'ora (sarebbe un'interpretazione): i valori del file hanno l'ora e il momento «Non indicato».
 * Il valore può avere l'unità scritta accanto («112 mg/dL»): vale quella scelta per il file.
 */
export function glucoseFromTable(
  rows: readonly (readonly string[])[],
  c: GlucoseFileChoice,
  /** Il numero di ogni riga nel file, se il lettore ha saltato le righe vuote. */
  lines?: readonly number[],
): GlucoseFileResult {
  const readings: GlucoseReading[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  let outside = 0;
  let repeated = 0;
  let firstProblem: GlucoseFileResult['firstProblem'] = null;
  const skip = (row: number, reason: string | null) => {
    skipped++;
    if (reason && !firstProblem) firstProblem = { row, reason };
  };
  rows.forEach((cells, i) => {
    const row = lines?.[i] ?? i + 1;
    const dayCell = (cells[c.dayColumn] ?? '').trim();
    const valueCell = (cells[c.valueColumn] ?? '')
      .trim()
      .replace(/\s*(mg\/dl|mmol\/l)$/i, '')
      .trim();
    const looksLikeValue = hasDigit(dayCell) && hasDigit(valueCell);
    const d = glucoseDayFrom(dayCell, c.dayFormat);
    if (!d)
      return skip(
        row,
        looksLikeValue ? `il giorno «${dayCell}» non è nel formato ${c.dayFormat}` : null,
      );
    if (!valueCell) return skip(row, null);
    const v = parseGlucose(valueCell, c.unit);
    if ('error' in v) return skip(row, hasDigit(valueCell) ? `${v.error}: «${valueCell}»` : null);
    let at: string | null = null;
    if (c.timeColumn !== null) {
      const timeCell = c.timeColumn === 'giorno' ? d.rest : (cells[c.timeColumn] ?? '');
      const t = glucoseTimeFrom(timeCell);
      if (!t) return skip(row, `l’ora «${timeCell.trim()}» non si legge`);
      at = t.at;
    }
    if ((c.from && d.on < c.from) || (c.to && d.on > c.to)) {
      outside++;
      return;
    }
    const key = [d.on, at ?? '', v.value].join('|');
    if (seen.has(key)) {
      repeated++;
      return;
    }
    seen.add(key);
    readings.push({ on: d.on, at, moment: 'non_indicato', value: v.value, unit: c.unit });
  });
  return { readings: sortGlucoseReadings(readings), skipped, firstProblem, outside, repeated };
}

/**
 * Il formato del giorno che legge più celle della colonna, da proporre; a parità vince il primo
 * dell'elenco, quello italiano (01/02/2026 è il primo febbraio).
 */
export function guessGlucoseDayFormat(
  rows: readonly (readonly string[])[],
  column: number,
): GlucoseDayFormat {
  let best: GlucoseDayFormat = GLUCOSE_DAY_FORMATS[0];
  let bestCount = -1;
  for (const f of GLUCOSE_DAY_FORMATS) {
    const n = rows.filter((r) => glucoseDayFrom(r[column] ?? '', f)).length;
    if (n > bestCount) {
      best = f;
      bestCount = n;
    }
  }
  return best;
}

/** Quante colonne ha la tabella: la riga più larga. */
export const glucoseTableWidth = (rows: readonly (readonly string[])[]) =>
  rows.reduce((w, r) => Math.max(w, r.length), 0);

/**
 * Le colonne da proporre, dal contenuto delle prime 200 righe: il giorno è la prima colonna con
 * giorni; l'ora è la cella del giorno se ha anche l'ora, se no una colonna con ore; il valore la
 * prima colonna con numeri che non sia una di queste. Una proposta: il medico la cambia.
 */
export function guessGlucoseColumns(rows: readonly (readonly string[])[]): {
  day: number | null;
  time: number | 'giorno' | null;
  value: number | null;
} {
  const width = glucoseTableWidth(rows);
  const sample = rows.slice(0, 200);
  const share = (col: number, test: (s: string) => boolean) => {
    const filled = sample.filter((r) => (r[col] ?? '').trim());
    return filled.length ? filled.filter((r) => test(r[col]!.trim())).length / filled.length : 0;
  };
  const anyDay = (s: string) => GLUCOSE_DAY_FORMATS.some((f) => glucoseDayFrom(s, f));
  const columns = [...Array(width).keys()];
  const day = columns.find((k) => share(k, anyDay) >= 0.5) ?? null;
  // L'ora nella cella del giorno va con quel giorno: prima di un'altra colonna di ore.
  const withTime = (s: string) =>
    GLUCOSE_DAY_FORMATS.some((f) => {
      const d = glucoseDayFrom(s, f);
      return !!d?.rest && !!glucoseTimeFrom(d.rest)?.at;
    });
  const time: number | 'giorno' | null =
    day !== null && share(day, withTime) >= 0.5
      ? 'giorno'
      : (columns.find((k) => k !== day && share(k, (s) => !!glucoseTimeFrom(s)?.at) >= 0.5) ??
        null);
  const value =
    columns.find(
      (k) =>
        k !== day &&
        k !== time &&
        share(k, (s) => /^\d{1,3}(?:[.,]\d)?(?:\s*(?:mg\/dl|mmol\/l))?$/i.test(s)) >= 0.5,
    ) ?? null;
  return { day, time, value };
}
