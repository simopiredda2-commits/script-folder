import { normalizeSearchText } from './search';

/**
 * Elenco delle malattie dell'art. 139 del DPR 1124/1965 (DM 15 novembre 2023, D320): righe e
 * ricerca. Funzioni pure: il servizio le usa su un indice in memoria della versione in uso.
 */

/** Una riga dell'elenco, come la trascrizione la scrive. */
export interface OccupationalDiseaseRow {
  /** «I», «II» o «III». */
  list: string;
  /** Da «1» a «7». */
  group: string;
  groupTitle: string;
  /** «01», o «10.01» per i sottonumeri della lista III. */
  agentNumber: string;
  agent: string | null;
  /** La lavorazione, quando lo stesso agente ne ha più d'una. */
  work: string | null;
  section: string | null;
  heading: string | null;
  /** Null dove la Gazzetta non stampa la malattia. */
  disease: string | null;
  /** Il codice identificativo nella forma regolare (I.1.01.). */
  code: string;
  /** Il codice come stampato; null se non stampato. */
  printedCode: string | null;
  icd10: string | null;
  position: number;
  transcriptionNote: string | null;
  decreeNote: string | null;
}

/** Le liste dell'elenco, con il loro titolo nella Gazzetta. */
export const OCCUPATIONAL_DISEASE_LISTS = ['I', 'II', 'III'] as const;
export type OccupationalDiseaseList = (typeof OCCUPATIONAL_DISEASE_LISTS)[number];

/** Il codice identificativo nella forma regolare: lista, gruppo, agente (e sottonumero), col punto. */
export const OCCUPATIONAL_DISEASE_CODE = /^(I|II|III)\.([1-7])\.(\d{2})\.(?:(\d{2})\.)?$/;

/** La lista di un codice identificativo (I.1.01. → «I»); null se il codice non ha la forma. */
export function listOfCode(code: string): OccupationalDiseaseList | null {
  const m = OCCUPATIONAL_DISEASE_CODE.exec(code.trim());
  return m ? (m[1] as OccupationalDiseaseList) : null;
}

/** Il testo che descrive l'agente di una riga: l'agente, o la lavorazione se l'agente non c'è. */
export const agentText = (r: Pick<OccupationalDiseaseRow, 'agent' | 'work'>) =>
  [r.agent, r.work].filter(Boolean).join(' — ');

export interface OccupationalDiseaseIndex {
  rows: readonly OccupationalDiseaseRow[];
  /** Per riga, le parole cercabili: agente, lavorazione, sezione, titolo, malattia, codici. */
  words: readonly (readonly string[])[];
}

/** L'indice delle righe, nell'ordine della Gazzetta. */
export function indexOccupationalDiseases(
  rows: readonly OccupationalDiseaseRow[],
): OccupationalDiseaseIndex {
  const sorted = [...rows].sort((a, b) => a.position - b.position);
  return {
    rows: sorted,
    words: sorted.map((r) =>
      normalizeSearchText(
        [
          r.agent,
          r.work,
          r.section,
          r.heading,
          r.disease,
          r.code,
          r.printedCode,
          r.icd10,
          `lista ${r.list}`,
        ]
          .filter(Boolean)
          .join(' '),
      )
        .split(' ')
        .filter(Boolean),
    ),
  };
}

export interface OccupationalDiseaseSearch {
  hits: OccupationalDiseaseRow[];
  total: number;
}

/** Un codice identificativo scritto intero o in parte: «I.2», «I.2.04», «III.6.10.01.». */
const CODE_QUERY = /^(?:I|II|III)(?:\.[1-7](?:\.\d{2}(?:\.\d{2})?)?)?\.?$/i;
/** Un codice ICD-10 scritto intero o in parte: «M75», «M75.1». */
const ICD10_QUERY = /^[A-Z]\d{2}(?:\.\d{0,2})?$/i;

/**
 * Il codice ICD-10 cercato è nella cella: uguale o più preciso di un codice scritto (M75 copre
 * M75.1), o la sua categoria dentro un intervallo (C82-C96 copre C90.0). Più valori separati da
 * uno spazio: basta uno.
 */
export function icd10Covers(cell: string | null, code: string): boolean {
  const c = code.trim().toUpperCase().replace(/\.$/, '');
  return (cell ?? '')
    .split(' ')
    .filter(Boolean)
    .some((part) => {
      const [from, to] = part.split('-');
      if (to === undefined) return from!.startsWith(c) || c.startsWith(from!);
      const cat = c.slice(0, 3);
      return cat >= from!.slice(0, 3) && cat <= to.slice(0, 3);
    });
}

/**
 * Le righe che rispondono a quello che il medico scrive, nell'ordine della Gazzetta: un codice
 * identificativo («I.2.04») trova le righe con quel codice o che cominciano così; un codice ICD-10
 * («M75.1») le righe che lo coprono (icd10Covers); altrimenti tutte le parole, ognuna come inizio di una parola
 * della riga, in qualunque ordine («spalla tendin», «rumore»). `list` restringe a una lista.
 */
export function searchOccupationalDiseases(
  index: OccupationalDiseaseIndex,
  query: string,
  limit: number,
  list?: OccupationalDiseaseList,
): OccupationalDiseaseSearch {
  const q = query.trim();
  let match: (r: OccupationalDiseaseRow, i: number) => boolean;
  if (CODE_QUERY.test(q)) {
    const prefix = q.toUpperCase().replace(/\.?$/, '.');
    match = (r) => r.code.startsWith(prefix);
  } else if (ICD10_QUERY.test(q)) {
    match = (r) => icd10Covers(r.icd10, q);
  } else {
    const wanted = normalizeSearchText(q).split(' ').filter(Boolean);
    if (!wanted.length) return { hits: [], total: 0 };
    match = (_r, i) => wanted.every((w) => index.words[i]!.some((x) => x.startsWith(w)));
  }
  const hits: OccupationalDiseaseRow[] = [];
  let total = 0;
  index.rows.forEach((r, i) => {
    if (list && r.list !== list) return;
    if (!match(r, i)) return;
    total++;
    if (hits.length < limit) hits.push(r);
  });
  return { hits, total };
}

/** Le righe di un codice identificativo (lo stesso agente può avere più malattie). */
export function occupationalDiseasesByCode(
  index: OccupationalDiseaseIndex,
  code: string,
): OccupationalDiseaseRow[] {
  const c = code.trim();
  return index.rows.filter((r) => r.code === c);
}
