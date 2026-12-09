import { normalizeSearchText } from './search';

/**
 * Elenco delle malattie infettive sottoposte a sorveglianza (allegato A del DM 7 marzo 2022, nella
 * versione del DM 7 agosto 2026; D426), con il codice e l'allerta delle specifiche PREMAL: righe e
 * ricerca. Funzioni pure: il servizio le usa su un indice in memoria della versione in uso.
 */

/** Una riga dell'elenco, come la trascrizione la scrive. */
export interface InfectiousDiseaseRow {
  /** Uno o più codici ICD-9-CM come stampati («070.51 – 070.54»). */
  code: string;
  disease: string;
  /** La cella della Gazzetta com'è, con codici e malattia. */
  printedText: string;
  /** Il codice PREMAL: unico per riga («0701», «0663CH»). */
  premalCode: string;
  premalDisease: string;
  /** «Allerta sanitaria» delle specifiche PREMAL: segnalazione entro 12 ore invece di 48. */
  alert: boolean;
  position: number;
  pdfPage: number | null;
  specsPage: number | null;
  transcriptionNote: string | null;
  decreeNote: string | null;
}

/** Il codice PREMAL di una riga dell'elenco. */
export const PREMAL_CODE = /^\d{3,5}(?:CH|ZI|ZC)?$/;

/**
 * I codici ICD-9-CM di una riga, come li stampa la Gazzetta, senza separatori: «070.51 – 070.54»
 * → 070.51 e 070.54; «012-012.8» → 012 e 012.8 (gli estremi dell'intervallo).
 */
export function icd9CodesOf(code: string): string[] {
  return code.match(/\d{3}(?:\.\d{1,2})?/g) ?? [];
}

export interface InfectiousDiseaseIndex {
  rows: readonly InfectiousDiseaseRow[];
  /** Per riga, le parole cercabili: malattia, nome PREMAL, testo stampato e codici. */
  words: readonly (readonly string[])[];
}

/** L'indice delle righe, nell'ordine della Gazzetta. */
export function indexInfectiousDiseases(
  rows: readonly InfectiousDiseaseRow[],
): InfectiousDiseaseIndex {
  const sorted = [...rows].sort((a, b) => a.position - b.position);
  return {
    rows: sorted,
    words: sorted.map((r) =>
      normalizeSearchText([r.disease, r.premalDisease, r.printedText, r.premalCode].join(' '))
        .split(' ')
        .filter(Boolean),
    ),
  };
}

export interface InfectiousDiseaseSearch {
  hits: InfectiousDiseaseRow[];
  total: number;
}

/** Un codice ICD-9-CM scritto intero o in parte: «070», «070.5», «066.3». */
const ICD9_QUERY = /^\d{3}(?:\.\d{0,2})?$/;
/** Un codice PREMAL con le lettere delle arbovirosi: «0663ZI». */
const PREMAL_LETTERS_QUERY = /^\d{4}(?:CH|ZI|ZC)$/i;

/**
 * Le righe che rispondono a quello che il medico scrive, nell'ordine della Gazzetta. Senza testo,
 * tutte. Un codice ICD-9-CM («070.1», «070») trova le righe con un codice che comincia così, e
 * quelle il cui codice PREMAL comincia con le stesse cifre; un codice PREMAL con le lettere
 * («0663ZI») la sua riga; altrimenti tutte le parole, ognuna come inizio di una parola della riga,
 * in qualunque ordine («epatite a», «lyme», «tossinf»).
 */
export function searchInfectiousDiseases(
  index: InfectiousDiseaseIndex,
  query: string,
  limit: number,
): InfectiousDiseaseSearch {
  const q = query.trim();
  let match: (r: InfectiousDiseaseRow, i: number) => boolean;
  if (!q) match = () => true;
  else if (ICD9_QUERY.test(q)) {
    const digits = q.replace('.', '');
    match = (r) =>
      icd9CodesOf(r.code).some((c) => c.startsWith(q)) || r.premalCode.startsWith(digits);
  } else if (PREMAL_LETTERS_QUERY.test(q)) {
    match = (r) => r.premalCode === q.toUpperCase();
  } else {
    const wanted = normalizeSearchText(q).split(' ').filter(Boolean);
    if (!wanted.length) return { hits: [], total: 0 };
    match = (_r, i) => wanted.every((w) => index.words[i]!.some((x) => x.startsWith(w)));
  }
  const hits: InfectiousDiseaseRow[] = [];
  let total = 0;
  index.rows.forEach((r, i) => {
    if (!match(r, i)) return;
    total++;
    if (hits.length < limit) hits.push(r);
  });
  return { hits, total };
}

/** La riga di un codice PREMAL; null se il codice non è nell'elenco. */
export function infectiousDiseaseByPremalCode(
  index: InfectiousDiseaseIndex,
  premalCode: string,
): InfectiousDiseaseRow | null {
  const c = premalCode.trim().toUpperCase();
  return index.rows.find((r) => r.premalCode === c) ?? null;
}
