import { exemptionServiceProblems, leaListProblems } from './exemptions';
import { type DataRecord, type DatasetKind, periodBounds } from './kinds';
import { normalizeSearchText } from './search';

/**
 * Diagnosi ICD-9-CM (D186): gerarchia, controlli sull'elenco intero e ricerca per descrizione o per
 * codice. Il medico scrive le parole che conosce, in qualunque ordine. I titoli brevi dei
 * sottocodici («Altro», «Linfonodi») si capiscono con i titoli dei padri, che valgono anche per la
 * ricerca: «frattura colles esposta» trova 813.51, il cui titolo è solo «Frattura di Colles».
 */

export interface DiagnosisRow {
  code: string;
  description: string;
  parentCode: string | null;
  includedTerms: string | null;
  notes: string | null;
  chapter: string | null;
  section: string | null;
}

export interface DiagnosisHit extends DiagnosisRow {
  /** Ha sottocodici: per codificare si sceglie il codice più specifico. */
  category: boolean;
  /** I padri, dal più generale: danno il senso ai titoli brevi. */
  path: { code: string; description: string }[];
}

/** Il padre di un codice: senza l'ultima cifra (250.00 → 250.0 → 250); null per le categorie. */
export function icd9Parent(code: string): string | null {
  const m = /^([VE]?\d+)\.(\d+)$/.exec(code);
  if (!m) return null;
  return m[2]!.length === 1 ? m[1]! : `${m[1]}.${m[2]!.slice(0, -1)}`;
}

/** Codice per i confronti: maiuscolo, senza punti né spazi (4019 e 401.9 sono lo stesso codice). */
export const icd9Key = (code: string) => code.trim().toUpperCase().replace(/[\s.]/g, '');

/**
 * Ordine della classificazione: prima i codici numerici, poi i V, poi gli E; dentro, la categoria
 * e poi i decimali come testo, così il padre viene prima dei figli (250, 250.0, 250.00, 250.01, 250.1).
 */
export function compareIcd9(a: string, b: string): number {
  const parse = (c: string) => {
    const m = /^([VE]?)(\d+)(?:\.(\d+))?$/.exec(c.trim().toUpperCase());
    return m ? { group: ['', 'V', 'E'].indexOf(m[1]!), n: Number(m[2]), dec: m[3] ?? '' } : null;
  };
  const x = parse(a);
  const y = parse(b);
  if (!x || !y) return a.localeCompare(b);
  return x.group - y.group || x.n - y.n || (x.dec < y.dec ? -1 : x.dec > y.dec ? 1 : 0);
}

export interface StructureProblem {
  /** Posizione della voce nell'elenco controllato. */
  index: number;
  field: string;
  problem: string;
}

/**
 * Ogni codice una volta sola: con due righe dello stesso codice ne varrebbe una a caso, quella che
 * il database legge per prima (D239).
 */
function repeatedCodes(records: readonly DataRecord[]): StructureProblem[] {
  const seen = new Set<string>();
  const problems: StructureProblem[] = [];
  records.forEach((r, index) => {
    const code = String(r.code);
    if (seen.has(code))
      problems.push({ index, field: 'code', problem: `${code}: codice ripetuto` });
    seen.add(code);
  });
  return problems;
}

/**
 * ICD-10-IM (D311): ogni riga una volta sola (l'identificativo) e, per lo stesso codice, periodi di
 * validità che non si sovrappongono. Altrimenti a una data varrebbero due righe, e una a caso. Il
 * padre non si controlla: è il file ufficiale, e una riga in meno per un padre fuori posto
 * toglierebbe un codice buono.
 */
function icd10imProblems(records: readonly DataRecord[]): StructureProblem[] {
  const problems: StructureProblem[] = [];
  const ids = new Set<string>();
  const byCode = new Map<string, { index: number; from: string; to: string }[]>();
  records.forEach((r, index) => {
    const id = String(r.identifier);
    if (ids.has(id)) {
      problems.push({ index, field: 'identifier', problem: `${id}: riga ripetuta` });
      return;
    }
    ids.add(id);
    const { from, to } = periodBounds(String(r.validity));
    const list = byCode.get(String(r.code)) ?? [];
    list.push({ index, from, to });
    byCode.set(String(r.code), list);
  });
  for (const [code, list] of byCode) {
    list.sort((a, b) => a.from.localeCompare(b.from) || a.index - b.index);
    for (let i = 1; i < list.length; i++) {
      const prev = list[i - 1]!;
      const cur = list[i]!;
      if (cur.from <= prev.to)
        problems.push({
          index: cur.index,
          field: 'validity',
          problem: `${code}: due righe valgono insieme fra il ${cur.from} e il ${cur.to < prev.to ? cur.to : prev.to}`,
        });
    }
  }
  return problems;
}

/**
 * Controlli che guardano l'elenco intero, oltre alla forma di ogni campo: per le diagnosi ogni
 * codice una volta sola, e il padre di ogni sottocodice è il codice senza l'ultima cifra e c'è
 * nell'elenco; per le prestazioni aggiuntive ogni codice una volta sola (D239); per ICD-10-IM una
 * riga valida per codice a ogni data (D311); per le prestazioni delle esenzioni il codice o la
 * descrizione secondo il tipo della voce (D338); per gli allegati 4A, 9 e 10 dei LEA il codice delle
 * diagnosi, delle forme cliniche e delle prestazioni (D350). Per gli altri tipi nessun controllo.
 */
export function structureProblems(
  kind: DatasetKind,
  records: readonly DataRecord[],
): StructureProblem[] {
  if (kind === 'prestazioni_aggiuntive') return repeatedCodes(records);
  if (kind === 'diagnosi_icd10im') return icd10imProblems(records);
  if (kind === 'esenzioni_prestazioni') return exemptionServiceProblems(records);
  if (kind === 'lea_elenchi') return leaListProblems(records);
  if (kind !== 'diagnosi') return [];
  const codes = new Set(records.map((r) => String(r.code)));
  const seen = new Set<string>();
  const problems: StructureProblem[] = [];
  records.forEach((r, index) => {
    const code = String(r.code);
    const parent = typeof r.parentCode === 'string' ? r.parentCode : '';
    if (seen.has(code)) {
      problems.push({ index, field: 'code', problem: `${code}: codice ripetuto` });
      return;
    }
    seen.add(code);
    const expected = icd9Parent(code);
    if (expected === null && parent) {
      problems.push({
        index,
        field: 'parentCode',
        problem: `${code}: una categoria di tre cifre non ha padre (scritto ${parent})`,
      });
    } else if (expected !== null && parent !== expected) {
      problems.push({
        index,
        field: 'parentCode',
        problem: `${code}: il padre è ${expected}, non ${parent || 'vuoto'}`,
      });
    } else if (expected !== null && !codes.has(expected)) {
      problems.push({
        index,
        field: 'parentCode',
        problem: `${code}: il padre ${expected} non c'è`,
      });
    }
  });
  return problems;
}

/** Parole che non distinguono una diagnosi dall'altra. «con», «senza» e «non» invece sì. */
/** Parole che non distinguono una diagnosi dall'altra (articoli, preposizioni, «e», «o»). */
export const STOP_WORDS: ReadonlySet<string> = new Set([
  'a',
  'ad',
  'agli',
  'ai',
  'al',
  'alla',
  'alle',
  'allo',
  'che',
  'come',
  'da',
  'dagli',
  'dai',
  'dal',
  'dalla',
  'dalle',
  'dei',
  'degli',
  'del',
  'della',
  'delle',
  'dello',
  'di',
  'e',
  'ed',
  'fra',
  'gli',
  'i',
  'il',
  'in',
  'la',
  'le',
  'lo',
  'nei',
  'negli',
  'nel',
  'nella',
  'nelle',
  'o',
  'od',
  'per',
  'su',
  'sul',
  'sulla',
  'tra',
  'un',
  'una',
  'uno',
]);

/** Le parole di un testo, per la ricerca delle diagnosi (anche ICD-10-IM, D311). */
export const searchWords = (text: string | null) =>
  normalizeSearchText(text ?? '')
    .split(' ')
    .filter(Boolean);
const words = searchWords;

/** Le parole di una domanda che distinguono una diagnosi dall'altra. */
export const queryWords = (q: string) => words(q).filter((w) => !STOP_WORDS.has(w));

/**
 * Punti di una voce per le parole della domanda, tutte necessarie: nel titolo 3, nei termini inclusi
 * 2, nei titoli dei padri e nella sezione 1; 0 se ne manca una.
 */
export function wordScore(
  e: { title: string[]; terms: string[]; context: string[] },
  ws: readonly string[],
): number {
  let score = 0;
  for (const w of ws) {
    const s = matches(e.title, w) ? 3 : matches(e.terms, w) ? 2 : matches(e.context, w) ? 1 : 0;
    if (!s) return 0;
    score += s;
  }
  return score;
}

interface Entry {
  item: DiagnosisRow;
  order: number;
  key: string;
  title: string[];
  terms: string[];
  /** Titoli dei padri e sezione: trovano la voce, ma contano meno del suo titolo. */
  context: string[];
  path: DiagnosisHit['path'];
}

/** Una voce dell'indice alfabetico del manuale ICD-9-CM (D455), come stampata. */
export interface AlphabeticRow {
  identifier: string;
  parentIdentifier: string | null;
  level: number;
  term: string;
  /** I codici come stampati: «250.8 [731.8]»; nelle tabelle uno per colonna. */
  codes: string | null;
  /** I rimandi, separati da «; »: «V. aborto, indotto», «v. anche …». */
  reference: string | null;
  /** «ipertensione» o «neoplasie» per le righe delle tabelle. */
  tableName: string | null;
}

/**
 * Una sigla delle diagnosi (D459): le parole intere da una fonte ufficiale e la voce dell'indice
 * alfabetico con il codice stampato e quello terminale che si propone.
 */
export interface AbbreviationRow {
  abbreviation: string;
  words: string;
  indexIdentifier: string;
  indexCode: string;
  code: string;
}

export interface DiagnosisIndex {
  entries: Entry[];
  byKey: Map<string, Entry>;
  children: Map<string, number>;
  /** L'indice alfabetico in uso, se c'è (D455): il motore dei codici proposti ne legge le voci. */
  alphabetic: readonly AlphabeticRow[];
  /** Le sigle in uso, se ci sono (D459): valgono con l'indice alfabetico, che ne ha le voci. */
  abbreviations: readonly AbbreviationRow[];
}

export function indexDiagnoses(
  rows: readonly DiagnosisRow[],
  alphabetic: readonly AlphabeticRow[] = [],
  abbreviations: readonly AbbreviationRow[] = [],
): DiagnosisIndex {
  const sorted = [...rows].sort((a, b) => compareIcd9(a.code, b.code));
  const byCode = new Map(sorted.map((r) => [r.code, r]));
  const children = new Map<string, number>();
  for (const r of sorted) {
    if (r.parentCode) children.set(r.parentCode, (children.get(r.parentCode) ?? 0) + 1);
  }
  const ancestors = (r: DiagnosisRow) => {
    const out: DiagnosisRow[] = [];
    const seen = new Set<string>();
    for (let p = r.parentCode; p && byCode.has(p) && !seen.has(p); p = byCode.get(p)!.parentCode) {
      seen.add(p);
      out.unshift(byCode.get(p)!);
    }
    return out;
  };
  const entries = sorted.map((item, order) => {
    const up = ancestors(item);
    return {
      item,
      order,
      key: icd9Key(item.code),
      title: words(item.description),
      terms: words(item.includedTerms),
      context: [...up.flatMap((a) => words(a.description)), ...words(item.section)],
      path: up.map((a) => ({ code: a.code, description: a.description })),
    };
  });
  return {
    entries,
    byKey: new Map(entries.map((e) => [e.key, e])),
    children,
    alphabetic,
    abbreviations,
  };
}

const toHit = (index: DiagnosisIndex, e: Entry): DiagnosisHit => ({
  ...e.item,
  category: (index.children.get(e.item.code) ?? 0) > 0,
  path: e.path,
});

/** La voce di un codice, scritto con o senza punto; null se non c'è. */
export function diagnosisByCode(index: DiagnosisIndex, code: string): DiagnosisHit | null {
  const e = index.byKey.get(icd9Key(code));
  return e ? toHit(index, e) : null;
}

/** Una domanda che è un codice o il suo inizio: 401, 401.9, 4019, V17, e880. */
const isCodeQuery = (q: string) => /^[EV]?\d[\d.]*$/i.test(q.trim());

/** Una parola della domanda vale se è l'inizio di una parola (quelle di una o due lettere intere). */
const matches = (list: string[], w: string) =>
  w.length <= 2 ? list.includes(w) : list.some((x) => x.startsWith(w));

export interface DiagnosisSearch {
  hits: DiagnosisHit[];
  /** Quante voci rispondono alla domanda, anche oltre il limite. */
  total: number;
}

/**
 * Le diagnosi con tutte le parole della domanda, in qualunque ordine: nel titolo (3 punti), nei
 * termini inclusi (2) o nei titoli dei padri e nella sezione (1). A parità di punti, l'ordine della
 * classificazione: la categoria e poi i suoi sottocodici. Una domanda fatta di cifre cerca il codice.
 */
export function searchDiagnoses(
  index: DiagnosisIndex,
  query: string,
  limit: number,
): DiagnosisSearch {
  const q = query.trim();
  if (!normalizeSearchText(q)) return { hits: [], total: 0 };
  const scored: { e: Entry; score: number }[] = [];
  if (isCodeQuery(q)) {
    const key = icd9Key(q);
    for (const e of index.entries) if (e.key.startsWith(key)) scored.push({ e, score: 0 });
  } else {
    const ws = queryWords(q);
    if (!ws.length) return { hits: [], total: 0 };
    for (const e of index.entries) {
      const score = wordScore(e, ws);
      if (score) scored.push({ e, score });
    }
  }
  scored.sort((a, b) => b.score - a.score || a.e.order - b.e.order);
  return { hits: scored.slice(0, limit).map(({ e }) => toHit(index, e)), total: scored.length };
}
