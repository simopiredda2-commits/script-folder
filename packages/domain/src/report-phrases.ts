/**
 * Le frasi del refertante (D473, D476): nel testo di un referto, le frasi che contengono le parole
 * scritte da un medico titolare in Strumenti, copiate tali e quali. Il programma non ha parole sue
 * (MDCG 2019-11 rev. 1, punto 3.1; D294), non dà un ordine per importanza, non colora e non sceglie:
 * mostra le frasi nell'ordine del documento, accanto alla scelta di chi lavora il referto (D472).
 */

/** Quante parole tiene lo studio, e quanto è lunga una parola o un'espressione. */
export const REPORT_WORDS_LIMITS = { words: 100, length: 60 } as const;

/** Oltre queste frasi si dice quante altre ce ne sono: il documento si legge aprendolo. */
export const REPORT_PHRASES_SHOWN = 30;

/** Senza maiuscole e senza accenti: «Approfondìre» e «approfondire» si trovano allo stesso modo. */
export function searchForm(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** Una parola o un'espressione dello studio, con gli spazi ridotti a uno. */
const tidy = (w: string) => w.replace(/\s+/g, ' ').trim();

/**
 * Le parole dello studio pulite: senza spazi in più, senza righe vuote e senza doppioni, anche per
 * maiuscole e accenti; resta la prima com'è scritta.
 */
export function cleanReportWords(words: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of words) {
    const w = tidy(raw);
    const key = searchForm(w);
    if (!w || seen.has(key)) continue;
    seen.add(key);
    out.push(w);
  }
  return out;
}

/** I problemi delle parole, con le frasi da mostrare; vuoto se vanno bene. */
export function reportWordsProblems(words: readonly string[]): string[] {
  const clean = cleanReportWords(words);
  const problems: string[] = [];
  if (clean.length > REPORT_WORDS_LIMITS.words)
    problems.push(`Al più ${REPORT_WORDS_LIMITS.words} parole o espressioni`);
  const long = clean.filter((w) => w.length > REPORT_WORDS_LIMITS.length);
  if (long.length)
    problems.push(
      `Al più ${REPORT_WORDS_LIMITS.length} caratteri per riga: ${long.map((w) => `«${w.slice(0, 20)}…»`).join(', ')}`,
    );
  const short = clean.filter((w) => searchForm(w).replace(/[^\p{L}\p{N}]/gu, '').length < 3);
  if (short.length)
    problems.push(`Almeno 3 lettere o cifre per riga: ${short.map((w) => `«${w}»`).join(', ')}`);
  return problems;
}

/**
 * Le frasi del testo, nell'ordine. Una riga che continua la precedente (la precedente non finisce
 * con un segno di fine frase e questa comincia con una minuscola) si unisce; poi si spezza dopo «.»,
 * «!» e «?» seguiti da uno spazio e da una maiuscola o da una cifra. Le righe delle tabelle, che
 * cominciano con una maiuscola o una cifra, restano righe.
 */
export function sentencesOf(text: string): string[] {
  const lines: string[] = [];
  let joinable = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = tidy(raw);
    if (!line) {
      joinable = false;
      continue;
    }
    if (joinable && /^\p{Ll}/u.test(line)) lines[lines.length - 1] += ` ${line}`;
    else lines.push(line);
    joinable = !/[.!?:;]$/.test(lines[lines.length - 1]!);
  }
  return lines
    .flatMap((l) => l.split(/(?<=[.!?])\s+(?=[\p{Lu}\p{N}«"(])/u))
    .map((s) => s.trim())
    .filter(Boolean);
}

export interface ReportPhrase {
  /** La frase com'è nel documento; gli a capo diventano spazi. */
  text: string;
  /** Le parole dello studio che contiene, com'erano scritte in Strumenti. */
  words: string[];
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Le frasi che contengono almeno una delle parole, nell'ordine del documento, senza doppioni. Una
 * parola si cerca all'inizio delle parole del testo, senza maiuscole e senza accenti: «approfond»
 * trova «approfondimento» e «Approfondire», non «riapprofondire».
 */
export function reporterPhrases(text: string, words: readonly string[]): ReportPhrase[] {
  const patterns = cleanReportWords(words).map((w) => ({
    word: w,
    re: new RegExp(`(?<![\\p{L}\\p{N}])${escape(searchForm(w)).replace(/ /g, '\\s+')}`, 'u'),
  }));
  if (!patterns.length) return [];
  const seen = new Set<string>();
  const out: ReportPhrase[] = [];
  for (const sentence of sentencesOf(text)) {
    const form = searchForm(sentence);
    const found = patterns.filter((p) => p.re.test(form)).map((p) => p.word);
    if (!found.length || seen.has(sentence)) continue;
    seen.add(sentence);
    out.push({ text: sentence, words: found });
  }
  return out;
}
