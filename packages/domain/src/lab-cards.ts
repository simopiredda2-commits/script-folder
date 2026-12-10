import { labNumber, type LabPosition } from './clinical';

/**
 * Le schede delle linee guida accanto agli esami (D367, D372–D374, D445): quale scheda va con un
 * esame e il confronto del valore con il limite che il medico ha scelto per il paziente.
 *
 * Il programma non sceglie mai la classe o il limite dai dati del paziente: abbina la scheda
 * all'esame dal codice LOINC, o dal nome, e con la stessa unità; il limite lo sceglie il medico,
 * fra quelli della scheda. Il confronto con il limite scelto dall'utilizzatore cambia solo la
 * rappresentazione del risultato (MDCG 2019-11 rev. 1, punto f.1; D369).
 */

export type LimitOperator = '<' | '≤' | '≥' | '>' | 'tra';

/** Il limite di una fascia, come nei file delle schede e come si salva quando il medico lo sceglie. */
export interface CardLimit {
  op: LimitOperator;
  min?: number | null;
  max?: number | null;
  testo: string;
  nome: string;
}

/** Gli esami a cui va una scheda: codici LOINC, parole del nome, unità dei valori. */
export interface CardExams {
  loinc: readonly string[];
  nomi: readonly string[];
  esclusi: readonly string[];
  unita: string;
}

/** Un esame come lo si legge nella cartella: nome, unità e, se c'è, il codice LOINC. */
export interface ExamIdentity {
  esame: string;
  unita?: string | null;
  codiceLoinc?: string | null;
}

/**
 * L'unità scritta in un modo solo: minuscole, senza spazi, «²» come «2», la virgola come punto,
 * «mq» come «m2». «mg/dL» e «mg/dl» sono la stessa unità; «mmol/L» e «mg/dL» no.
 */
export function normalizeUnit(u: string | null | undefined): string {
  return (u ?? '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/,/g, '.')
    .replace(/mq\b/g, 'm2');
}

/** Le due unità sono la stessa; un'unità vuota non è uguale a nessuna. */
export const sameUnit = (a: string | null | undefined, b: string | null | undefined): boolean => {
  const x = normalizeUnit(a);
  return x !== '' && x === normalizeUnit(b);
};

/** Il nome dell'esame per le parole delle schede: minuscolo, senza accenti, solo lettere e cifre. */
export function normalizeExamName(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * La scheda va con l'esame: con il codice LOINC, se l'esame lo ha, è uno dei codici della scheda;
 * senza, il nome contiene una delle parole della scheda e nessuna delle escluse. In tutti e due i
 * casi l'unità è quella della scheda: con un'altra unità i numeri della scheda non valgono.
 */
export function cardMatchesExam(exams: CardExams, exam: ExamIdentity): boolean {
  if (!sameUnit(exam.unita, exams.unita)) return false;
  if (exam.codiceLoinc?.trim()) return exams.loinc.includes(exam.codiceLoinc.trim());
  const name = normalizeExamName(exam.esame);
  const has = (p: string) => new RegExp(p, 'u').test(name);
  return exams.nomi.some(has) && !exams.esclusi.some(has);
}

/**
 * Il valore rispetto al limite scelto dal medico: «above» o «below» fuori dal limite, null dentro,
 * o quando il confronto non si fa (un valore che non si legge senza dubbi, un'unità diversa).
 * «< 100» è superato da 100; «≤ 125» da 126; «≥ 60» non è raggiunto da 59; «tra 49 e 58» comprende
 * i due estremi.
 */
export function limitPosition(
  value: string | null | undefined,
  unit: string | null | undefined,
  limit: CardLimit & { unita: string },
): LabPosition | null {
  if (!sameUnit(unit, limit.unita)) return null;
  const v = labNumber(value);
  if (v === null) return null;
  const min = limit.min ?? null;
  const max = limit.max ?? null;
  switch (limit.op) {
    case '<':
      return max !== null && v >= max ? 'above' : null;
    case '≤':
      return max !== null && v > max ? 'above' : null;
    case '>':
      return min !== null && v <= min ? 'below' : null;
    case '≥':
      return min !== null && v < min ? 'below' : null;
    case 'tra':
      if (min !== null && v < min) return 'below';
      return max !== null && v > max ? 'above' : null;
  }
}

/** I numeri del limite da disegnare nel grafico: uno, o due per «tra». */
export function limitLines(limit: CardLimit): number[] {
  return [limit.min, limit.max].filter((n): n is number => typeof n === 'number');
}
