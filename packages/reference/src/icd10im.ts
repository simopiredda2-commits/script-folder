import { compareIcd9, icd9Key, queryWords, searchWords, wordScore } from './diagnoses';
import { normalizeSearchText } from './search';

/**
 * Diagnosi ICD-10-IM (D311): l'elenco sistematico del Ministero della Salute, con il periodo di
 * validità di ogni riga, e la tabella di transcodifica da e verso ICD-9-CM. Come per ICD-9-CM (D186)
 * il medico cerca per parole, in qualunque ordine, o per codice; i titoli dei padri, blocco e
 * capitolo compresi, danno il senso ai titoli brevi. Si cerca fra le righe valide alla data: capitoli
 * e blocchi danno la gerarchia ma non sono codici da usare. Non suggerisce diagnosi: cerca nella
 * classificazione.
 */

/** Una riga dell'elenco sistematico, valida alla data in cui si cerca. */
export interface Icd10imRow {
  code: string;
  description: string;
  /** «Tipo» dell'elenco: chapter, block, cat 3…cat 6. */
  level: string;
  parentCode: string | null;
  /** Codice terminale: si usa per codificare. */
  terminal: boolean;
  /** La croce della doppia classificazione: «no», «esplicita» o «possibile». */
  dagger: string;
  asterisk: boolean;
  includedTerms: string | null;
  excludedTerms: string | null;
  notes: string | null;
  validFrom: string;
  validTo: string;
}

export interface Icd10imHit extends Icd10imRow {
  /** Non terminale: per codificare si sceglie un sottocodice. */
  category: boolean;
  /** I padri, dal capitolo: danno il senso ai titoli brevi. */
  path: { code: string; description: string }[];
}

/** La forma di un codice ICD-10-IM da usare (non un capitolo né un blocco). */
export const ICD10IM_CODE_PATTERN = /^[A-Z]\d{2}(?:\.[0-9A-Z]{1,4})?$/;

/**
 * Codice per i confronti: maiuscolo, senza punti, spazi, croce e asterisco (E11.9, e119 e E11.9*
 * sono lo stesso codice).
 */
export const icd10imKey = (code: string) =>
  code
    .trim()
    .toUpperCase()
    .replace(/[\s.†*]/gu, '');

/** Il segno della doppia classificazione scritto dopo il codice nella tabella di transcodifica. */
export const icd10imMark = (code: string): '†' | '*' | null => {
  const last = code.trim().slice(-1);
  return last === '†' || last === '*' ? last : null;
};

/** Il codice senza il segno della doppia classificazione. */
export const icd10imBare = (code: string) => code.trim().replace(/[†*]$/u, '');

const PARTS = /^([A-Z])(\d{2})(?:\.([0-9A-Z]+))?$/;

/**
 * Ordine della classificazione: la lettera, il numero e poi i caratteri dopo il punto come testo,
 * così il padre viene prima dei figli (E11, E11.0, E11.00, E11.1). Capitoli e blocchi in fondo.
 */
export function compareIcd10im(a: string, b: string): number {
  const x = PARTS.exec(icd10imBare(a).toUpperCase());
  const y = PARTS.exec(icd10imBare(b).toUpperCase());
  if (!x || !y) return x ? -1 : y ? 1 : a.localeCompare(b);
  const dx = x[3] ?? '';
  const dy = y[3] ?? '';
  return (
    x[1]!.localeCompare(y[1]!) || Number(x[2]) - Number(y[2]) || (dx < dy ? -1 : dx > dy ? 1 : 0)
  );
}

/** Una riga è un codice (non un capitolo né un blocco). */
const isCode = (r: Icd10imRow) => r.level.startsWith('cat');

interface Entry {
  item: Icd10imRow;
  order: number;
  key: string;
  title: string[];
  terms: string[];
  context: string[];
  path: Icd10imHit['path'];
}

export interface Icd10imIndex {
  entries: Entry[];
  byKey: Map<string, Entry>;
}

/**
 * L'indice delle righe valide a una data. Se lo stesso codice compare due volte vale la riga che
 * comincia più tardi (l'importazione non lascia passare due righe valide insieme).
 */
export function indexIcd10im(rows: readonly Icd10imRow[]): Icd10imIndex {
  const byCode = new Map<string, Icd10imRow>();
  for (const r of rows) {
    const prev = byCode.get(r.code);
    if (!prev || r.validFrom > prev.validFrom) byCode.set(r.code, r);
  }
  const ancestors = (r: Icd10imRow) => {
    const out: Icd10imRow[] = [];
    const seen = new Set<string>([r.code]);
    for (let p = r.parentCode; p && byCode.has(p) && !seen.has(p); p = byCode.get(p)!.parentCode) {
      seen.add(p);
      out.unshift(byCode.get(p)!);
    }
    return out;
  };
  const codes = [...byCode.values()].filter(isCode).sort((a, b) => compareIcd10im(a.code, b.code));
  const entries = codes.map((item, order) => {
    const up = ancestors(item);
    return {
      item,
      order,
      key: icd10imKey(item.code),
      title: searchWords(item.description),
      terms: searchWords(item.includedTerms),
      context: up.flatMap((a) => searchWords(a.description)),
      path: up.map((a) => ({ code: a.code, description: a.description })),
    };
  });
  return { entries, byKey: new Map(entries.map((e) => [e.key, e])) };
}

const toHit = (e: Entry): Icd10imHit => ({ ...e.item, category: !e.item.terminal, path: e.path });

/** La voce di un codice valida alla data dell'indice, scritto con o senza punto; null se non c'è. */
export function icd10imByCode(index: Icd10imIndex, code: string): Icd10imHit | null {
  const e = index.byKey.get(icd10imKey(code));
  return e ? toHit(e) : null;
}

/** Una domanda che è un codice o il suo inizio: I1, I10, E11.9, e119. */
const isCodeQuery = (q: string) => /^[A-Z]\d[0-9A-Z.]*$/i.test(q.trim());

export interface Icd10imSearch {
  hits: Icd10imHit[];
  /** Quante voci rispondono alla domanda, anche oltre il limite. */
  total: number;
}

/**
 * Le diagnosi con tutte le parole della domanda, con i punti della ricerca ICD-9-CM: titolo,
 * termini inclusi, titoli dei padri. A parità di punti, l'ordine della classificazione. Una domanda
 * fatta come un codice cerca il codice.
 */
export function searchIcd10im(index: Icd10imIndex, query: string, limit: number): Icd10imSearch {
  const q = query.trim();
  if (!normalizeSearchText(q)) return { hits: [], total: 0 };
  const scored: { e: Entry; score: number }[] = [];
  if (isCodeQuery(q)) {
    const key = icd10imKey(q);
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
  return { hits: scored.slice(0, limit).map(({ e }) => toHit(e)), total: scored.length };
}

/** Una riga della tabella di transcodifica, valida alla data in cui si guarda. */
export interface TranscodingRow {
  icd9Code: string;
  icd9Title: string | null;
  /** Come lo scrive la tabella, con la croce o l'asterisco se c'è. */
  icd10Code: string;
  icd10Title: string | null;
  validFrom: string;
  validTo: string;
}

export interface TranscodingIndex {
  from10: Map<string, TranscodingRow[]>;
  from9: Map<string, TranscodingRow[]>;
}

export function indexTranscoding(rows: readonly TranscodingRow[]): TranscodingIndex {
  const from10 = new Map<string, TranscodingRow[]>();
  const from9 = new Map<string, TranscodingRow[]>();
  const add = (map: Map<string, TranscodingRow[]>, key: string, r: TranscodingRow) => {
    const list = map.get(key);
    if (list) list.push(r);
    else map.set(key, [r]);
  };
  for (const r of rows) {
    add(from10, icd10imKey(r.icd10Code), r);
    add(from9, icd9Key(r.icd9Code), r);
  }
  return { from10, from9 };
}

/** Un codice ICD-9-CM che la tabella collega a un codice ICD-10-IM. */
export interface Icd9Equivalent {
  code: string;
  title: string | null;
}

/**
 * I codici ICD-9-CM che la tabella di transcodifica collega al codice ICD-10-IM, ognuno una volta,
 * nell'ordine della classificazione. Possono essere più d'uno: sceglie il medico.
 */
export function icd9Equivalents(index: TranscodingIndex, icd10Code: string): Icd9Equivalent[] {
  const seen = new Map<string, Icd9Equivalent>();
  for (const r of index.from10.get(icd10imKey(icd10Code)) ?? []) {
    if (!seen.has(r.icd9Code)) seen.set(r.icd9Code, { code: r.icd9Code, title: r.icd9Title });
  }
  return [...seen.values()].sort((a, b) => compareIcd9(a.code, b.code));
}

/** Un codice ICD-10-IM che la tabella collega a un codice ICD-9-CM. */
export interface Icd10imEquivalent {
  code: string;
  /** La croce o l'asterisco della doppia classificazione, come la scrive la tabella. */
  mark: '†' | '*' | null;
  title: string | null;
}

/** I codici ICD-10-IM che la tabella collega al codice ICD-9-CM, ognuno una volta, in ordine. */
export function icd10imEquivalents(index: TranscodingIndex, icd9Code: string): Icd10imEquivalent[] {
  const seen = new Map<string, Icd10imEquivalent>();
  for (const r of index.from9.get(icd9Key(icd9Code)) ?? []) {
    const code = icd10imBare(r.icd10Code);
    if (!seen.has(code))
      seen.set(code, { code, mark: icd10imMark(r.icd10Code), title: r.icd10Title });
  }
  return [...seen.values()].sort((a, b) => compareIcd10im(a.code, b.code));
}
