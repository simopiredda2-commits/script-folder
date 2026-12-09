import { checkFiscalCode, fiscalCodeCoherence } from '@mmg/domain';
import type { DocBlock } from '@mmg/domain/document-lines';
import { MAX_CELL_CHARS, MAX_CELLS, MAX_COLUMNS, MAX_ROWS } from './limits';
import { type Deadline, FileRejected, type ImportTable, type TableRecord } from './table';

/**
 * Documenti a sezioni (D379, D386): una cartella stampata da un altro programma, in HTML, testo,
 * Word o PDF, diventa una tabella per sezione, una riga per voce. Il lettore è generale e non
 * nomina il programma d'origine (regola 2, D147, D173): conosce titoli, sezioni, voci di elenco,
 * parti divise da « - », coppie «Etichetta: valore», note e sottotitoli con una data. Dove vanno i
 * dati lo sceglie il medico nella mappatura, come per ogni altro file.
 *
 * Ogni formato si riduce a una sequenza di pezzi (`DocBlock`, nel dominio): titoli con il loro
 * livello (1 il più grande) e righe di testo con il rientro. Da qui in poi il percorso è uno solo.
 */

/** Voce di una sezione: il testo, il sottotitolo sopra (se c'è) e le note attaccate. */
export interface DocItem {
  text: string;
  subtitle: string;
  notes: string[];
}

export interface DocSection {
  title: string;
  items: DocItem[];
}

/** Una cartella: i titoli e le righe dell'intestazione, poi le sezioni. */
export interface DocRecord {
  titles: string[];
  header: string[];
  sections: DocSection[];
}

/** Una data scritta come giorno/mese/anno. */
export const TEXT_DATE = /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/;
/** Segno di una voce di elenco all'inizio della riga. */
const ITEM_MARK = /^[-–•·*▪◦]\s+/;
/** Riga di nota attaccata alla voce sopra. */
const NOTE_MARK = /^note\s*:\s*/i;
/** Separatore delle parti di una voce. */
const PART_SEPARATOR = /\s+[-–]\s+/;
/**
 * «Etichetta: valore»: un'etichetta breve, di al più quattro parole, che comincia con una lettera;
 * l'apostrofo diritto o tipografico («Da dove viene l’INR», D424).
 */
const LABEL = /^([\p{L}][\p{L}.'’ ]{0,29}?)\s*:\s*([\s\S]*)$/u;
/** Un'etichetta di una o due parole minuscole dentro un valore («dal: … fino al: …»). */
const INNER_LABEL = /\s([\p{Ll}][\p{Ll}]{0,8}(?: [\p{Ll}]{1,8})?)\s*:(?=\s|$)/gu;

const MAX_PARTS = 20;

/** Spazi compattati; la «μ» greca come il segno di micro, che i documenti usano l'una o l'altro. */
const clean = (s: string) =>
  s
    .replace(/\s+/g, ' ')
    .replace(/\u03bc/g, '\u00b5')
    .trim();
const words = (s: string) => s.split(' ').filter(Boolean).length;

/** Le sezioni: il livello di titolo con più titoli senza data (a parità, il più profondo). */
function sectionLevel(blocks: DocBlock[]): number {
  const counts = new Map<number, number>();
  for (const b of blocks)
    if (b.kind === 'heading' && !TEXT_DATE.test(b.text))
      counts.set(b.level, (counts.get(b.level) ?? 0) + 1);
  let best = Number.POSITIVE_INFINITY;
  let most = 0;
  for (const [level, n] of counts)
    if (n > most || (n === most && level > best)) {
      best = level;
      most = n;
    }
  return best;
}

/**
 * Dai pezzi alle cartelle. I titoli sopra il livello delle sezioni aprono una cartella nuova (un
 * documento può contenerne più d'una); i titoli più in basso, o dello stesso livello con una data
 * dentro una sezione, sono sottotitoli («Prescritti il …»). Le righe prima della prima sezione sono
 * l'intestazione. Una riga «Note: …» o rientrata va con la voce sopra.
 */
export function documentRecords(blocks: DocBlock[], deadline: Deadline): DocRecord[] {
  const level = sectionLevel(blocks);
  const records: DocRecord[] = [];
  let rec: DocRecord = { titles: [], header: [], sections: [] };
  let section: DocSection | null = null;
  let subtitle = '';
  let last: DocItem | null = null;
  for (const b of blocks) {
    deadline.check();
    const text = clean(b.text);
    if (!text) continue;
    if (b.kind === 'heading') {
      last = null;
      if (b.level < level) {
        if (rec.sections.length) {
          records.push(rec);
          rec = { titles: [], header: [], sections: [] };
        }
        rec.titles.push(text);
        section = null;
        subtitle = '';
        continue;
      }
      if (section && (b.level > level || TEXT_DATE.test(text))) {
        subtitle = text;
        continue;
      }
      section = { title: text, items: [] };
      rec.sections.push(section);
      subtitle = '';
      continue;
    }
    const item = b.item || ITEM_MARK.test(text);
    if (!section) {
      // Un documento senza titoli di sezione: le voci cominciano con il primo elenco.
      if (item && level === Number.POSITIVE_INFINITY) {
        section = { title: 'Voci', items: [] };
        rec.sections.push(section);
      } else {
        rec.header.push(text);
        continue;
      }
    }
    if (!item && last && (NOTE_MARK.test(text) || b.indent > 0)) {
      const note = text.replace(NOTE_MARK, '').trim();
      if (note) last.notes.push(note);
      continue;
    }
    last = { text: text.replace(ITEM_MARK, ''), subtitle, notes: [] };
    section.items.push(last);
  }
  if (rec.sections.length || rec.header.length || rec.titles.length) records.push(rec);
  return records;
}

/** Chi è il paziente, dall'intestazione: senza interpretare altro. */
export interface DocIdentity {
  nominativo: string;
  nascita: string;
  luogo: string;
  codiceFiscale: string;
}

const NAME_LABEL =
  /^(?:paziente|assistit[oa]|nominativo|cognome e nome|nome e cognome|intestatari[oa])\s*:\s*(.+)$/i;
const TITLE_NAME =
  /\b(?:cartella|scheda|paziente|assistit[oa]|riepilogo)\b.*?(?:\s(?:di|del|della)\s|:\s*)(.+)$/i;
const NAME_PREFIX =
  /^(?:(?:del|della|il|la)\s+)?(?:paziente|assistit[oa]|sig\.?(?:ra)?|signor[a]?)\s+/i;
const BIRTH_LINE = /\bnat[oa]\b|\bnato\/a\b|\bnascita\b/i;
const BIRTH_PLACE = /\bnat[oa](?:\/a)?\s+a\s+(.+?)\s+il\s+\d/i;
const FISCAL_CODES =
  /\b[A-Z]{6}[0-9LMNPQRSTUV]{2}[ABCDEHLMPRST][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]\b/g;

/**
 * Il codice fiscale del paziente fra quelli dell'intestazione, che può riportare anche quello del
 * medico o dello studio (D386). Con la data di nascita vale solo il codice formalmente corretto che
 * porta quella data; senza, solo un codice che sia l'unico. Altrimenti nessuno: il paziente si cerca
 * da cognome, nome e data di nascita, e la riga non va mai a un altro.
 */
function patientFiscalCode(text: string, nascita: string): string {
  const found = [...new Set(text.toUpperCase().match(FISCAL_CODES) ?? [])];
  const d = TEXT_DATE.exec(nascita);
  if (!d) return found.length === 1 ? found[0]! : '';
  const iso = `${d[3]}-${d[2]!.padStart(2, '0')}-${d[1]!.padStart(2, '0')}`;
  const fits = found.filter(
    (c) =>
      checkFiscalCode(c).valid &&
      fiscalCodeCoherence({ codiceFiscale: c, nascita: iso }).length === 0,
  );
  return fits.length === 1 ? fits[0]! : '';
}

export function documentIdentity(rec: DocRecord): DocIdentity {
  const lines = [...rec.titles, ...rec.header];
  let nominativo = '';
  for (const l of rec.header) {
    const m = NAME_LABEL.exec(l);
    if (m) {
      nominativo = m[1]!;
      break;
    }
  }
  if (!nominativo)
    for (const t of [...rec.titles].reverse()) {
      const m = TITLE_NAME.exec(t);
      if (m) {
        nominativo = m[1]!;
        break;
      }
    }
  nominativo = clean(nominativo.replace(NAME_PREFIX, '').replace(/[.,;:]+$/, ''));
  const birth = lines.find((l) => BIRTH_LINE.test(l) && TEXT_DATE.test(l)) ?? '';
  const nascita = TEXT_DATE.exec(birth)?.[0] ?? '';
  const luogo = clean(BIRTH_PLACE.exec(birth)?.[1] ?? '');
  const codiceFiscale = patientFiscalCode(lines.join(' '), nascita);
  return { nominativo, nascita, luogo, codiceFiscale };
}

/** Le colonne del paziente, in ogni foglio: il medico le abbina ai campi del paziente. */
export const IDENTITY_COLUMNS = [
  'Paziente: nominativo',
  'Paziente: data di nascita',
  'Paziente: luogo di nascita',
  'Paziente: codice fiscale',
] as const;

const identityCells = (id: DocIdentity) => [id.nominativo, id.nascita, id.luogo, id.codiceFiscale];

/** Una parte «Etichetta: valore», con le etichette brevi dentro il valore («… fino al: …»). */
function labelled(part: string): [string, string][] | null {
  const m = LABEL.exec(part);
  if (!m || words(m[1]!) > 4) return null;
  const out: [string, string][] = [];
  let label = clean(m[1]!);
  let rest = m[2]!;
  INNER_LABEL.lastIndex = 0;
  let inner: RegExpExecArray | null;
  let from = 0;
  while ((inner = INNER_LABEL.exec(rest))) {
    out.push([label, clean(rest.slice(from, inner.index))]);
    label = inner[1]!;
    from = inner.index + inner[0].length;
  }
  rest = rest.slice(from);
  out.push([label, clean(rest)]);
  return out;
}

interface SplitItem {
  parts: string[];
  labels: [string, string][];
}

/** La prima parte di una voce è il suo testo, anche con i due punti («Emocromo: …»): mai un'etichetta. */
function splitItem(text: string): SplitItem {
  const parts: string[] = [];
  const labels: [string, string][] = [];
  for (const [k, piece] of text.split(PART_SEPARATOR).entries()) {
    const l = k > 0 ? labelled(piece) : null;
    if (l) labels.push(...l);
    else parts.push(piece);
  }
  return { parts, labels };
}

/** Un foglio in costruzione: colonne per nome, righe come mappe. */
class SheetBuilder {
  readonly columns: string[] = [];
  private readonly index = new Map<string, number>();
  readonly rows: Map<number, string>[] = [];
  constructor(
    readonly name: string,
    fixed: readonly string[],
  ) {
    for (const c of fixed) this.column(c);
  }
  column(name: string): number {
    const key = name.toLowerCase();
    let i = this.index.get(key);
    if (i === undefined) {
      i = this.columns.length;
      this.columns.push(name);
      this.index.set(key, i);
    }
    return i;
  }
  add(cells: [string, string][]): void {
    const row = new Map<number, string>();
    for (const [col, value] of cells) if (value) row.set(this.column(col), value);
    this.rows.push(row);
  }
}

/** Nome di una colonna d'etichetta: la seconda volta nella stessa voce, «Etichetta 2». */
function labelCells(labels: [string, string][], accepted: Set<string>): [string, string][] {
  const seen = new Map<string, number>();
  const out: [string, string][] = [];
  for (const [label, value] of labels) {
    const key = label.toLowerCase();
    if (!accepted.has(key)) continue;
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    out.push([n === 1 ? label : `${label} ${n}`, value]);
  }
  return out;
}

export interface NamedDocument {
  /** Nome del file dentro uno ZIP; null per un documento caricato da solo. */
  name: string | null;
  records: DocRecord[];
}

/**
 * Le tabelle dei documenti: «Intestazione» con una riga per cartella, poi un foglio per sezione
 * (le sezioni con lo stesso titolo, in più cartelle, nello stesso foglio). Le colonne del paziente
 * sono in ogni foglio; una parte con un'etichetta diventa una colonna se l'etichetta torna in almeno
 * due voci del foglio (o se la voce è una sola), altrimenti resta una parte come le altre.
 */
export function documentTables(docs: NamedDocument[], deadline: Deadline): ImportTable[] {
  const many = docs.length > 1 || docs.some((d) => d.name !== null);
  const fixed = [...IDENTITY_COLUMNS, ...(many ? ['Documento'] : [])];
  const header = new SheetBuilder('Intestazione', fixed);
  const sections = new Map<string, { title: string; entries: [DocIdentity, string, DocItem][] }>();
  for (const doc of docs)
    for (const rec of doc.records) {
      deadline.check();
      const id = documentIdentity(rec);
      const base: [string, string][] = [
        ...IDENTITY_COLUMNS.map((c, i): [string, string] => [c, identityCells(id)[i]!]),
        ...(many ? [['Documento', doc.name ?? ''] as [string, string]] : []),
      ];
      const cells: [string, string][] = [...base];
      rec.titles.forEach((t, i) => cells.push([`Titolo ${i + 1}`, t]));
      let plain = 0;
      for (const line of rec.header) {
        const l = labelled(line);
        if (l && l.length === 1) cells.push([l[0]![0], l[0]![1]]);
        else cells.push([`Riga ${++plain}`, line]);
      }
      header.add(cells);
      for (const s of rec.sections) {
        const key = s.title.toLowerCase();
        const entry = sections.get(key) ?? { title: s.title, entries: [] };
        sections.set(key, entry);
        for (const item of s.items) entry.entries.push([id, doc.name ?? '', item]);
      }
    }
  const tables = [header];
  const used = new Set(['intestazione']);
  for (const { title, entries } of sections.values()) {
    let name = title;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${title} (${n})`;
    used.add(name.toLowerCase());
    const split = entries.map(([, , item]) => splitItem(item.text));
    // Le etichette che tornano in almeno due voci, o tutte se la voce è una sola.
    const count = new Map<string, number>();
    for (const s of split)
      for (const key of new Set(s.labels.map(([l]) => l.toLowerCase())))
        count.set(key, (count.get(key) ?? 0) + 1);
    const accepted = new Set(
      [...count].filter(([, n]) => n >= 2 || entries.length === 1).map(([k]) => k),
    );
    const subtitles = entries.some(([, , item]) => item.subtitle);
    const parts = Math.min(
      MAX_PARTS,
      Math.max(
        0,
        ...split.map(
          (s) => s.parts.length + s.labels.filter(([l]) => !accepted.has(l.toLowerCase())).length,
        ),
      ),
    );
    const sheet = new SheetBuilder(name, [
      ...fixed,
      ...(subtitles ? ['Sottotitolo'] : []),
      'Voce',
      'Testo',
      ...Array.from({ length: parts }, (_, i) => `Parte ${i + 1}`),
    ]);
    entries.forEach(([id, docName, item], k) => {
      deadline.check();
      const s = split[k]!;
      // Le parti con un'etichetta che non diventa colonna restano parti, al loro posto.
      const positional: string[] = [];
      for (const [p, piece] of item.text.split(PART_SEPARATOR).entries()) {
        const l = p > 0 ? labelled(piece) : null;
        if (!l || l.some(([label]) => !accepted.has(label.toLowerCase()))) positional.push(piece);
      }
      const cells: [string, string][] = [
        ...IDENTITY_COLUMNS.map((c, i): [string, string] => [c, identityCells(id)[i]!]),
        ...(many ? [['Documento', docName] as [string, string]] : []),
        ...(subtitles ? [['Sottotitolo', item.subtitle] as [string, string]] : []),
        ['Voce', item.text],
        ['Testo', positional.join(' - ')],
        ...positional.slice(0, MAX_PARTS).map((p, i): [string, string] => [`Parte ${i + 1}`, p]),
        ...labelCells(s.labels, accepted),
      ];
      if (item.notes.length) cells.push(['Note', item.notes.join('\n')]);
      sheet.add(cells);
    });
    tables.push(sheet);
  }
  return toTables(tables.filter((t) => t.rows.length > 0));
}

function toTables(sheets: SheetBuilder[]): ImportTable[] {
  let cells = 0;
  return sheets.map((s) => {
    if (s.columns.length > MAX_COLUMNS)
      throw new FileRejected(
        `Il foglio «${s.name.slice(0, 40)}» del documento avrebbe ${s.columns.length} colonne: oltre ${MAX_COLUMNS} non si importa.`,
      );
    if (s.rows.length > MAX_ROWS)
      throw new FileRejected(
        `Il foglio «${s.name.slice(0, 40)}» del documento supera ${MAX_ROWS.toLocaleString('it-IT')} voci: dividi il file.`,
      );
    // La prima riga sono i nomi delle colonne: l'intestazione che la mappatura propone.
    const records: TableRecord[] = s.rows.map((row, i) => {
      const out = s.columns.map((_, c) => {
        const v = row.get(c) ?? '';
        if (v.length > MAX_CELL_CHARS)
          throw new FileRejected(
            `Una voce del documento supera ${MAX_CELL_CHARS.toLocaleString('it-IT')} caratteri.`,
          );
        if (v) cells++;
        return v;
      });
      return { line: i + 2, cells: out };
    });
    records.unshift({ line: 1, cells: [...s.columns] });
    if (cells > MAX_CELLS)
      throw new FileRejected('Il documento ha troppi dati per una sola importazione: dividilo.');
    return { name: s.name.slice(0, 100), records, width: s.columns.length };
  });
}

/* Testo semplice --------------------------------------------------------------------------------- */

const UPPER_HEADING = (t: string) => {
  const letters = t.replace(/[^\p{L}]/gu, '');
  return (
    letters.length >= 3 &&
    t.length <= 80 &&
    letters === letters.toUpperCase() &&
    !/:\s*\S/.test(t) &&
    !TEXT_DATE.test(t)
  );
};
const DATE_SUBTITLE = /^[\p{L}][^:]{0,40}\b\d{1,2}\/\d{1,2}\/\d{4}$/u;

/**
 * Un documento di testo. I titoli si riconoscono da «#», «##», «###» (come li scrive la nostra
 * esportazione), da una riga sottolineata con «===» o «---», o da una riga tutta maiuscola: quelle
 * prima del primo testo sono titoli del documento, le altre sezioni. Una riga breve che finisce con
 * una data, seguita da una voce di elenco, è un sottotitolo. Il rientro di due spazi o più conta.
 */
export function textBlocks(text: string, deadline: Deadline): DocBlock[] {
  const lines = text.split(/\r\n|\r|\n/);
  const out: DocBlock[] = [];
  let content = false;
  for (let i = 0; i < lines.length; i++) {
    deadline.check();
    const raw = lines[i]!.replace(/\t/g, '    ').replace(/\u00a0/g, ' ');
    const t = raw.trim();
    if (!t) continue;
    const indent = raw.length - raw.trimStart().length;
    const md = /^(#{1,6})\s+(.+?)\s*#*$/.exec(t);
    if (md && indent < 4) {
      out.push({ kind: 'heading', level: md[1]!.length, text: md[2]! });
      continue;
    }
    const next = (lines[i + 1] ?? '').trim();
    if (indent === 0 && !ITEM_MARK.test(t) && /^={3,}$/.test(next)) {
      out.push({ kind: 'heading', level: 1, text: t });
      i++;
      continue;
    }
    if (indent === 0 && !ITEM_MARK.test(t) && /^-{3,}$/.test(next)) {
      out.push({ kind: 'heading', level: 2, text: t });
      i++;
      continue;
    }
    if (/^[=\-_*~]{3,}$/.test(t)) continue;
    if (indent === 0 && !ITEM_MARK.test(t) && UPPER_HEADING(t)) {
      out.push({ kind: 'heading', level: content ? 2 : 1, text: t });
      continue;
    }
    if (indent === 0 && DATE_SUBTITLE.test(t) && ITEM_MARK.test(next)) {
      out.push({ kind: 'heading', level: 3, text: t });
      continue;
    }
    out.push({ kind: 'line', text: t, indent: indent >= 2 ? 1 : 0, item: false });
    content = true;
  }
  return out;
}

/**
 * È un documento a sezioni o un testo delimitato? Un documento ha titoli o voci di elenco e righe
 * di lunghezza diversa; un CSV ha lo stesso numero di separatori in quasi tutte le righe.
 */
export function looksLikeDocumentText(text: string): boolean {
  const lines = text
    .split(/\r\n|\r|\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 400);
  if (lines.length < 2) return false;
  const markdown = lines.filter((l) => /^#{1,6}\s+\S/.test(l)).length;
  const items = lines.filter((l) => ITEM_MARK.test(l)).length;
  if (markdown === 0 && items < 2) return false;
  // Un separatore che dà lo stesso numero di campi a quasi tutte le righe: è una tabella.
  for (const sep of [';', '\t', '|', ',']) {
    const counts = lines.map((l) => l.split(sep).length - 1);
    const first = counts[0]!;
    if (first > 0 && counts.filter((c) => c === first).length >= lines.length * 0.9) return false;
  }
  return true;
}
