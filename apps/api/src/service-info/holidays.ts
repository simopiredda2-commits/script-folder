/**
 * Festivi nazionali, per i livelli di servizio (D405, D406): le manutenzioni si fanno fra le 22 e
 * le 6, o la domenica e nei festivi nazionali, annunciate almeno cinque giorni lavorativi prima.
 * Letti su Normattiva l'8/12/2026 (`docs/provenienze.md`, «Aggiornamenti del programma»):
 *
 * - legge 27 maggio 1949, n. 260, art. 2, in vigore dal 1/1/2026: le domeniche, 1 gennaio, lunedì
 *   dopo Pasqua, 25 aprile, 1 maggio, 15 agosto, 4 ottobre (dal 2026), 1 novembre, 8 dicembre,
 *   25 e 26 dicembre, con i giorni tolti dopo;
 * - legge 5 marzo 1977, n. 54, art. 1: non sono più festivi Epifania, San Giuseppe, Ascensione,
 *   Corpus Domini, Santi Pietro e Paolo, 2 giugno e 4 novembre;
 * - DPR 28 dicembre 1985, n. 792, art. 1: di nuovo festiva l'Epifania (6 gennaio); il 29 giugno
 *   solo per il comune di Roma, quindi non nazionale;
 * - legge 20 novembre 2000, n. 336, art. 1: di nuovo festivo il 2 giugno, dal 2001.
 */
const FIXED: readonly (readonly [month: number, day: number, from?: number])[] = [
  [1, 1],
  [1, 6],
  [4, 25],
  [5, 1],
  [6, 2],
  [8, 15],
  [10, 4, 2026],
  [11, 1],
  [12, 8],
  [12, 25],
  [12, 26],
];

/** La domenica di Pasqua (calendario gregoriano, algoritmo di Meeus), AAAA-MM-GG. */
export function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return iso(year, month, day);
}

const iso = (y: number, m: number, d: number) =>
  `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/** I festivi nazionali di un anno che non sono domeniche per legge, AAAA-MM-GG. */
export function nationalHolidays(year: number): string[] {
  const easter = new Date(`${easterSunday(year)}T12:00:00Z`);
  easter.setUTCDate(easter.getUTCDate() + 1);
  const monday = easter.toISOString().slice(0, 10);
  const fixed = FIXED.filter(([, , from]) => !from || year >= from).map(([m, d]) =>
    iso(year, m, d),
  );
  return [...fixed, monday].sort();
}

/** Il giorno AAAA-MM-GG è una domenica o un festivo nazionale. */
export function isSundayOrHoliday(day: string): boolean {
  const date = new Date(`${day}T12:00:00Z`);
  return date.getUTCDay() === 0 || nationalHolidays(date.getUTCFullYear()).includes(day);
}

/** Il giorno AAAA-MM-GG è lavorativo: dal lunedì al venerdì, fuori dai festivi nazionali. */
export function isWorkingDay(day: string): boolean {
  const date = new Date(`${day}T12:00:00Z`);
  return date.getUTCDay() !== 6 && !isSundayOrHoliday(day);
}

/** I giorni lavorativi interi dopo `from` e prima di `to` (AAAA-MM-GG, estremi esclusi). */
export function workingDaysBetween(from: string, to: string): number {
  let n = 0;
  const d = new Date(`${from}T12:00:00Z`);
  for (;;) {
    d.setUTCDate(d.getUTCDate() + 1);
    const day = d.toISOString().slice(0, 10);
    if (day >= to) return n;
    if (isWorkingDay(day)) n++;
  }
}
