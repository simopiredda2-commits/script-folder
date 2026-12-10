import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { provenance } from './scales';

/**
 * «Cerca nelle fonti» (D366, D460): uno degli strumenti che non decidono. Il medico scrive una
 * domanda; il programma cerca le parole in un indice in memoria delle fonti che ha già, senza servizi
 * esterni, e mostra i passi trovati con la fonte, la data e il collegamento. Non scrive consigli e non
 * riceve dati del paziente. Il testo si mostra solo dove si può riprodurre: gli atti ufficiali (legge
 * 633/1941, art. 5; D454). Delle schede tecniche dell'AIFA la sezione e il collegamento (D391), delle
 * linee guida dell'ISS il titolo, chi l'ha prodotta e il collegamento.
 *
 * Funzioni pure: le parole si confrontano per radice (minuscole, senza accenti, senza la vocale
 * finale), con l'inizio comune di almeno cinque lettere; i codici (con una cifra) solo uguali. I passi
 * si ordinano con BM25 e devono contenere almeno tre parole su cinque di quelle che le fonti hanno.
 */
export const SOURCE_SEARCH_DIR = join(import.meta.dirname, '..', 'data', 'fonti-ricerca');

const DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const TEXT = z.string().trim().min(1);

const snlgSchema = z
  .object({
    chiave: z.literal('snlg-concluse'),
    versione: TEXT,
    titolo: TEXT,
    /** La pagina dell'elenco sul sito dell'ISS. */
    pagina: z.string().url(),
    /** Quante linee guida conta la pagina («Mostrati … su 149 risultati»). */
    totale: z.number().int().positive(),
    avvertenza_della_pagina: TEXT,
    ...provenance,
    linee_guida: z
      .array(
        z
          .object({
            titolo: TEXT,
            /** La pagina della linea guida sul sito dell'ISS, con le lettere accentate codificate. */
            url: z.string().regex(/^https:\/\/www\.iss\.it\/-\/(?:[a-z0-9-]|%[0-9A-F]{2})+$/),
            pubblicata: DAY,
            aggiornata: DAY,
            produttore: TEXT,
          })
          .strict()
          .refine((g) => g.aggiornata >= g.pubblicata, {
            message: 'aggiornata prima di essere pubblicata',
          }),
      )
      .min(1),
  })
  .strict()
  .refine((c) => c.linee_guida.length === c.totale, {
    message: 'le linee guida non sono quante ne conta la pagina',
  })
  .refine((c) => new Set(c.linee_guida.map((g) => g.url)).size === c.linee_guida.length, {
    message: 'due linee guida con lo stesso indirizzo',
  });

const rcpSchema = z
  .object({
    chiave: z.literal('rcp-sezioni'),
    versione: TEXT,
    titolo: TEXT,
    ...provenance,
    sezioni: z
      .array(
        z
          .object({
            numero: z.string().regex(/^[4-6]\.[1-9]$/),
            /** Il testo dell'allegato 2 del D.Lgs. 219/2006 per la sezione. */
            titolo: TEXT,
            /** L'inizio del titolo, per le schermate. */
            breve: TEXT,
            /** Le parole della domanda che portano alla sezione: una scelta del programma. */
            parole: z.array(TEXT).min(1),
          })
          .strict()
          .refine((s) => s.titolo.startsWith(s.breve), {
            message: 'il titolo breve non è l’inizio del titolo',
          }),
      )
      .min(1)
      .refine((l) => new Set(l.map((s) => s.numero)).size === l.length, {
        message: 'due sezioni con lo stesso numero',
      }),
  })
  .strict();

export type SnlgCatalog = z.infer<typeof snlgSchema>;
export type RcpSections = z.infer<typeof rcpSchema>;
export type RcpSection = RcpSections['sezioni'][number];

/** L'elenco delle linee guida concluse del Sistema nazionale linee guida (ISS). */
export function loadSnlgCatalog(dir: string = SOURCE_SEARCH_DIR): SnlgCatalog {
  return snlgSchema.parse(JSON.parse(readFileSync(join(dir, 'snlg-concluse.json'), 'utf8')));
}

/** Le sezioni della scheda tecnica, dall'allegato 2 del D.Lgs. 219/2006. */
export function loadRcpSections(dir: string = SOURCE_SEARCH_DIR): RcpSections {
  return rcpSchema.parse(JSON.parse(readFileSync(join(dir, 'rcp-sezioni.json'), 'utf8')));
}

/**
 * Parole che non si cercano: articoli, preposizioni, congiunzioni e le parole delle domande (posso,
 * quando, come…), senza accenti.
 */
const STOPWORDS = new Set(
  (
    'a ad al alla alle allo agli ai all anche avere c che chi ci col coi come con contro cosa cui ' +
    'd da dal dalla dalle dallo dagli dai dall deve devo devono degli dei del della delle dello dell di ' +
    'dove e ed essere fa fare fra gli ha hanno ho i il in io l la le lo lui ma mi ne nei nel nella ' +
    'nelle nello negli nell no non o od per perche piu po posso possono puo qua quale quali quando ' +
    'quanto quanti quante quel quella quelle quelli quello quell questa queste questi questo quest qui ' +
    'se si sia sono su sui sul sulla sulle sullo sugli sull tra tu un una uno va'
  ).split(' '),
);

/** Una parola o un codice: lettere e cifre, con i punti, le barre e i trattini fra le cifre. */
const TOKEN = /[\p{L}\p{N}]+(?:[./-]\p{N}+)*/gu;

/** Minuscolo, senza accenti. */
export function foldText(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/**
 * La radice di una parola senza accenti: senza «mente» e senza le vocali finali, fino a quattro
 * lettere («controindicazioni» e «controindicazione» danno «controindicazion»).
 */
export function stemWord(word: string): string {
  let s = word;
  if (s.length > 7 && s.endsWith('mente')) s = s.slice(0, -5);
  while (s.length > 4 && /[aeio]$/.test(s)) s = s.slice(0, -1);
  if (s.length > 4 && /[cg]h$/.test(s)) s = s.slice(0, -1);
  return s;
}

const isCode = (key: string) => /\d/.test(key);

interface Token {
  start: number;
  end: number;
  key: string;
}

function tokenize(text: string): Token[] {
  const out: Token[] = [];
  for (const m of text.matchAll(TOKEN)) {
    const folded = foldText(m[0]);
    if (!isCode(folded) && (folded.length < 2 || STOPWORDS.has(folded))) continue;
    out.push({
      start: m.index,
      end: m.index + m[0].length,
      key: isCode(folded) ? folded : stemWord(folded),
    });
  }
  return out;
}

/** Due radici vanno insieme se sono uguali o se la più corta, di almeno cinque lettere, inizia l'altra. */
function related(a: string, b: string): boolean {
  if (a === b) return true;
  if (isCode(a) || isCode(b)) return false;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.length >= 5 && long.startsWith(short);
}

/** Un passo di una fonte: una voce di un atto, una scheda, una linea guida. */
export interface SourcePassage {
  id: string;
  tipo: 'atto' | 'scheda' | 'linea_guida';
  /** La fonte: l'atto, la scheda, l'elenco. */
  fonte: string;
  titolo: string;
  /** Dove si trova il passo nella fonte. */
  dove: string | null;
  /** Il testo che si mostra: solo dove la fonte si può riprodurre. */
  testo: string | null;
  /** Perché il testo non si mostra. */
  motivo: string | null;
  /** Altre parole che si cercano ma non si mostrano come testo (codici, chi ha prodotto). */
  cercaAnche: string | null;
  data: string | null;
  etichettaData: string | null;
  collegamenti: readonly { etichetta: string; url: string }[];
}

interface IndexedPassage {
  passage: SourcePassage;
  length: number;
}

export interface SourceIndex {
  passages: readonly IndexedPassage[];
  /** Radice o codice → i passi che lo contengono, con il numero di volte. */
  vocabulary: ReadonlyMap<string, ReadonlyMap<number, number>>;
  averageLength: number;
}

export function indexSources(passages: readonly SourcePassage[]): SourceIndex {
  const indexed: IndexedPassage[] = [];
  const vocabulary = new Map<string, Map<number, number>>();
  let total = 0;
  passages.forEach((passage, i) => {
    const tokens = [passage.titolo, passage.testo, passage.cercaAnche]
      .filter((t): t is string => !!t)
      .flatMap(tokenize);
    for (const t of tokens) {
      let postings = vocabulary.get(t.key);
      if (!postings) vocabulary.set(t.key, (postings = new Map<number, number>()));
      postings.set(i, (postings.get(i) ?? 0) + 1);
    }
    indexed.push({ passage, length: tokens.length });
    total += tokens.length;
  });
  return {
    passages: indexed,
    vocabulary,
    averageLength: indexed.length ? total / indexed.length : 0,
  };
}

/** Una parola della domanda: la sua radice e, per una sigla in maiuscolo, le parole intere (D459). */
export interface QueryTerm {
  surface: string;
  /** Ognuna basta: la parola, oppure tutte le parole intere della sigla. */
  alternatives: readonly (readonly string[])[];
}

/** Le parole della domanda da cercare, nell'ordine e senza ripetizioni. */
export function questionTerms(
  question: string,
  abbreviations?: ReadonlyMap<string, string>,
): QueryTerm[] {
  const terms: QueryTerm[] = [];
  const seen = new Set<string>();
  for (const m of question.matchAll(TOKEN)) {
    const folded = foldText(m[0]);
    if (!isCode(folded) && (folded.length < 2 || STOPWORDS.has(folded))) continue;
    const key = isCode(folded) ? folded : stemWord(folded);
    if (seen.has(key)) continue;
    seen.add(key);
    const alternatives: string[][] = [[key]];
    // Solo la sigla scritta come nell'elenco, in maiuscolo: «BPCO» sì, «bpco» no.
    const full = abbreviations?.get(m[0]);
    if (full) {
      const keys = [...new Set(tokenize(full).map((t) => t.key))];
      if (keys.length) alternatives.push(keys);
    }
    terms.push({ surface: m[0], alternatives });
  }
  return terms;
}

export interface SourceHit {
  passage: SourcePassage;
  score: number;
  /** Le parole trovate nel titolo e nel testo, come inizio e fine, per evidenziarle. */
  highlights: { titolo: [number, number][]; testo: [number, number][] };
}

export interface SourceSearch {
  hits: SourceHit[];
  /** Quanti passi rispondono, anche oltre il limite. */
  total: number;
  /** Le parole della domanda che nessun passo contiene: non contano. */
  unknown: string[];
}

const K1 = 1.2;
const B = 0.75;

/**
 * I passi che rispondono alla domanda, dal punteggio più alto. Le parole che nessun passo contiene
 * non contano: dei passi si tengono quelli con almeno tre parole su cinque delle altre.
 */
export function searchSources(
  index: SourceIndex,
  terms: readonly QueryTerm[],
  limit = 20,
): SourceSearch {
  const n = index.passages.length;
  const cache = new Map<string, Map<number, number>>();
  const postings = (key: string) => {
    let out = cache.get(key);
    if (out) return out;
    out = new Map<number, number>();
    if (isCode(key)) {
      for (const [d, tf] of index.vocabulary.get(key) ?? []) out.set(d, tf);
    } else {
      for (const [word, docs] of index.vocabulary) {
        if (!related(key, word)) continue;
        for (const [d, tf] of docs) out.set(d, (out.get(d) ?? 0) + tf);
      }
    }
    cache.set(key, out);
    return out;
  };
  const bm25 = (tf: number, df: number, length: number) =>
    (Math.log(1 + (n - df + 0.5) / (df + 0.5)) * tf * (K1 + 1)) /
    (tf + K1 * (1 - B + (B * length) / (index.averageLength || 1)));
  const perTerm = terms.map((t) => {
    const scores = new Map<number, number>();
    for (const keys of t.alternatives) {
      const lists = keys.map(postings);
      for (const d of lists[0]!.keys()) {
        if (!lists.every((l) => l.has(d))) continue;
        const length = index.passages[d]!.length;
        const s =
          lists.reduce((acc, l) => acc + bm25(l.get(d)!, l.size, length), 0) / lists.length;
        scores.set(d, Math.max(scores.get(d) ?? 0, s));
      }
    }
    return scores;
  });
  const known = perTerm.map((s) => s.size > 0);
  const unknown = terms.filter((_, i) => !known[i]).map((t) => t.surface);
  const counted = known.filter(Boolean).length;
  if (!counted) return { hits: [], total: 0, unknown };
  const need = Math.ceil(0.6 * counted);
  const acc = new Map<number, { score: number; matched: number }>();
  for (const scores of perTerm) {
    for (const [d, s] of scores) {
      const a = acc.get(d) ?? { score: 0, matched: 0 };
      a.score += s;
      a.matched += 1;
      acc.set(d, a);
    }
  }
  const ranked = [...acc]
    .filter(([, a]) => a.matched >= need)
    .map(([d, a]) => ({ d, score: (a.score * a.matched) / counted }))
    .sort((x, y) => y.score - x.score || x.d - y.d);
  const keys = terms.filter((_, i) => known[i]).flatMap((t) => t.alternatives.flat());
  return {
    hits: ranked.slice(0, limit).map(({ d, score }) => {
      const passage = index.passages[d]!.passage;
      return {
        passage,
        score,
        highlights: {
          titolo: highlights(passage.titolo, keys),
          testo: passage.testo ? highlights(passage.testo, keys) : [],
        },
      };
    }),
    total: ranked.length,
    unknown,
  };
}

/** Le posizioni delle parole del testo che vanno con le parole cercate. */
export function highlights(text: string, keys: readonly string[]): [number, number][] {
  return tokenize(text)
    .filter((t) => keys.some((k) => related(k, t.key)))
    .map((t) => [t.start, t.end]);
}

/** Le sezioni della scheda tecnica che la domanda nomina, nell'ordine della scheda. */
export function rcpSectionsFor(
  terms: readonly QueryTerm[],
  sections: readonly RcpSection[],
): RcpSection[] {
  const keys = new Set(terms.map((t) => t.alternatives[0]![0]!));
  return sections.filter((s) => s.parole.some((w) => keys.has(stemWord(foldText(w)))));
}

/**
 * Le radici della domanda che possono essere il principio attivo di un farmaco: di almeno cinque
 * lettere, che non sono codici e non portano a una sezione della scheda tecnica.
 */
export function drugStems(terms: readonly QueryTerm[], sections: readonly RcpSection[]): string[] {
  const sectionKeys = new Set(sections.flatMap((s) => s.parole.map((w) => stemWord(foldText(w)))));
  return terms
    .map((t) => t.alternatives[0]![0]!)
    .filter((k) => !isCode(k) && k.length >= 5 && /^[a-z]+$/.test(k) && !sectionKeys.has(k));
}

const FISCAL_CODE =
  /^[A-Z]{6}[0-9LMNPQRSTUV]{2}[ABCDEHLMPRST][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]$/;

/**
 * Se la domanda contiene un codice fiscale: di sedici caratteri, anche con le lettere al posto delle
 * cifre (omocodia), numerico di undici cifre, o un codice STP o ENI.
 */
export function hasFiscalCode(question: string): boolean {
  return question
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .some((w) => FISCAL_CODE.test(w) || /^\d{11}$/.test(w) || /^(?:STP|ENI)\d{13}$/.test(w));
}

/** Un nome per il confronto: minuscolo, senza accenti, le parole separate da uno spazio. */
export function nameKey(text: string): string {
  return foldText(text)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/**
 * Le sequenze di una, due o tre parole della domanda: un nome o un cognome di più parole («De
 * Luca») è una di queste.
 */
export function nameCandidates(question: string): string[] {
  const words = nameKey(question).split(' ').filter(Boolean);
  const out = new Set<string>();
  for (let i = 0; i < words.length; i++) {
    for (let k = 1; k <= 3 && i + k <= words.length; k++) out.add(words.slice(i, i + k).join(' '));
  }
  return [...out];
}
