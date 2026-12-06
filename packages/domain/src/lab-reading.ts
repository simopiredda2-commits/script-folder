/**
 * Lettura di un referto di laboratorio (D370): dal testo con la sua posizione sulla pagina alle
 * righe del referto (esame, valore, unità, intervallo stampato), con il codice fiscale, la data e
 * il laboratorio dell'intestazione. Il testo viene dal PDF (pdf.js) o dal riconoscimento di una
 * scansione (Tesseract), nel browser; qui c'è solo la lettura, senza programmi esterni. Le righe
 * sono una proposta: il medico le controlla e le conferma prima che entrino in cartella (D366).
 *
 * Il referto si legge come una tabella: la riga d'intestazione («Esame», «Esito» o «Risultato»,
 * «Valori di riferimento») dà le colonne; sopra ci sono il laboratorio e il paziente, sotto gli
 * esami. Le righe senza valore sono titoli di gruppo (dopo uno spazio) o dettagli dell'esame di
 * sopra (metodo, descrizione, note); le righe con il solo intervallo continuano l'intervallo di
 * sopra. Senza la riga d'intestazione si leggono le righe con un nome e un valore.
 */
import { checkFiscalCode } from './codice-fiscale';
import { LAB_RESULTS_MAX, labNumber } from './clinical';

/** Un pezzo di testo con la sua posizione: x dal bordo sinistro, y della linea di base dall'alto. */
export interface PlacedText {
  /** Pagina, da 1. */
  page: number;
  x: number;
  y: number;
  width: number;
  /** Altezza del carattere. */
  height: number;
  text: string;
  /** Fiducia del riconoscimento (0–100), solo per le scansioni. */
  confidence?: number;
}

/** Una riga letta dal referto, con i campi del modulo degli esami. */
export interface ReadLabRow {
  esame: string;
  /** Il valore come è stampato: un numero, con «<» o «>» se c'è, o un testo («Negativo»). */
  valore: string;
  unita?: string;
  minimo?: string;
  massimo?: string;
  /** L'intervallo come è stampato, quando non è un minimo e un massimo. */
  intervallo?: string;
  pagina: number;
  /** Il riconoscimento non è sicuro di qualche carattere: da guardare con più attenzione. */
  incerto?: boolean;
}

export interface LabReportReading {
  righe: ReadLabRow[];
  /** Il codice fiscale del paziente stampato sul referto, se c'è. */
  codiceFiscale: string | null;
  /** Data del referto (o, se manca, del prelievo o dell'accettazione), in ISO. */
  dataReferto: string | null;
  laboratorio: string | null;
  avvisi: string[];
}

/** Sotto questa fiducia una parola riconosciuta si segna come incerta. */
export const LOW_CONFIDENCE = 70;

/** I limiti dei campi del modulo degli esami. */
const MAX_NAME = 200;
const MAX_VALUE = 100;
const MAX_UNIT = 30;
const MAX_BOUND = 20;
const MAX_INTERVAL = 200;

interface Cell {
  x: number;
  end: number;
  text: string;
  low: boolean;
  /** Letta da una scansione. */
  ocr: boolean;
}

interface Line {
  page: number;
  y: number;
  height: number;
  cells: Cell[];
  text: string;
}

interface Columns {
  name: number;
  result: number;
  unit: number | null;
  ref: number | null;
  height: number;
}

type Column = 'name' | 'result' | 'unit' | 'ref';

const median = (xs: number[]): number => {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

const clean = (s: string) =>
  s
    .normalize('NFC')
    .replace(/[\u00A0\u2000-\u200B\u202F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Un pezzo con dentro più spazi di fila è una riga intera allineata con gli spazi: si divide nelle
 * sue colonne, con la posizione stimata dalla larghezza dei caratteri.
 */
function splitWide(it: PlacedText): PlacedText[] {
  const raw = it.text.replace(/[\u00A0\u2000-\u200B\u202F]/g, ' ');
  if (!/\S\s{3,}\S/.test(raw)) return [{ ...it, text: clean(raw) }];
  const per = it.width / Math.max(raw.length, 1);
  const out: PlacedText[] = [];
  const re = /\S+(?:\s{1,2}\S+)*/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw)))
    out.push({ ...it, x: it.x + m.index * per, width: m[0].length * per, text: clean(m[0]) });
  return out;
}

function toLine(page: number, items: PlacedText[]): Line {
  items.sort((a, b) => a.x - b.x);
  const h = median(items.map((i) => i.height)) || 10;
  const cells: Cell[] = [];
  for (const it of items) {
    const last = cells.at(-1);
    const low = it.confidence !== undefined && it.confidence < LOW_CONFIDENCE;
    const gap = last ? it.x - last.end : Infinity;
    if (last && gap <= 0.9 * h) {
      last.text += (gap > 0.15 * h ? ' ' : '') + it.text;
      last.end = Math.max(last.end, it.x + it.width);
      last.low ||= low;
      last.ocr ||= it.confidence !== undefined;
    } else
      cells.push({
        x: it.x,
        end: it.x + it.width,
        text: it.text,
        low,
        ocr: it.confidence !== undefined,
      });
  }
  return {
    page,
    y: median(items.map((i) => i.y)),
    height: h,
    cells,
    text: cells.map((c) => c.text).join(' '),
  };
}

/** Le righe di ogni pagina, dall'alto, con i pezzi raccolti in celle. */
function buildLines(items: readonly PlacedText[]): Line[] {
  const byPage = new Map<number, PlacedText[]>();
  for (const raw of items) {
    if (!Number.isFinite(raw.x) || !Number.isFinite(raw.y) || !(raw.height > 0)) continue;
    for (const it of splitWide(raw)) {
      if (!it.text) continue;
      const list = byPage.get(it.page) ?? [];
      list.push(it);
      byPage.set(it.page, list);
    }
  }
  const lines: Line[] = [];
  for (const page of [...byPage.keys()].sort((a, b) => a - b)) {
    const list = byPage.get(page)!.sort((a, b) => a.y - b.y || a.x - b.x);
    let current: PlacedText[] = [];
    let base = 0;
    let h = 0;
    for (const it of list) {
      if (current.length && Math.abs(it.y - base) <= Math.max(0.45 * Math.min(h, it.height), 0.5))
        current.push(it);
      else {
        if (current.length) lines.push(toLine(page, current));
        current = [it];
        base = it.y;
        h = it.height;
      }
    }
    if (current.length) lines.push(toLine(page, current));
  }
  return lines;
}

const headerWord = (s: string) => clean(s).replace(/[:.]+$/, '');
const H_NAME =
  /^(esame|esami|analisi|analita|analiti|test|descrizione|prestazione|parametro|parametri|indagine|determinazione)$/i;
const H_RESULT = /^(esito|esiti|risultato|risultati|valore|valori|result|results)$/i;
const H_UNIT = /^(unit[aà](\s+di\s+misura)?|u\.?\s?m|u\.?d\.?m|unit)$/i;
const H_REF = /(riferiment|intervall|range|valori\s+normali|limiti|v\.?\s*rif|v\.?\s*n\b)/i;

/** La riga d'intestazione della tabella, con l'inizio di ogni colonna. */
function headerOf(line: Line): Columns | null {
  const name = line.cells.find((c) => H_NAME.test(headerWord(c.text)));
  const result = line.cells.find((c) => H_RESULT.test(headerWord(c.text)));
  if (!name || !result || result.x <= name.x) return null;
  const unit = line.cells.find((c) => c.x > result.x && H_UNIT.test(headerWord(c.text)));
  const ref = line.cells.find((c) => c.x > result.x && c !== unit && H_REF.test(c.text));
  return {
    name: name.x,
    result: result.x,
    unit: unit?.x ?? null,
    ref: ref?.x ?? null,
    height: line.height,
  };
}

/**
 * La colonna di una cella, dal suo inizio: il confine fra due colonne è a metà fra le loro
 * intestazioni, perché i valori possono essere centrati e gli intervalli allineati a destra.
 */
function columnOf(cell: Cell, cols: Columns): Column {
  const starts = (
    [
      ['name', cols.name],
      ['result', cols.result],
      ['unit', cols.unit],
      ['ref', cols.ref],
    ] as Array<[Column, number | null]>
  )
    .filter((s): s is [Column, number] => s[1] !== null)
    .sort((a, b) => a[1] - b[1]);
  let col: Column = 'name';
  for (let i = 1; i < starts.length; i++)
    if (cell.x >= (starts[i - 1]![1] + starts[i]![1]) / 2) col = starts[i]![0];
  return col;
}

const FOOTER = /\bpag(?:ina|\.)?\s*\d+\s*(?:\/|di)\s*\d+\b/i;
const PUNCTUATION_ONLY = /^[\s.,;:_\-–—·*|]*$/;
const NUMBER = String.raw`[-+]?\d+(?:[.,]\d+)*`;
const VALUE_START = new RegExp(String.raw`^(?:[<>≤≥]=?\s*)?${NUMBER}`);
const QUALITATIVE =
  /^(negativ|positiv|assent|present|normal|nulla|tracce|rari|rare|scarsi|scarse|numeros|abbondant|non\s|debolmente|dubbi|reattiv|limpid|torbid|giall|paglierin)/i;
const valueLike = (s: string) => VALUE_START.test(s) || QUALITATIVE.test(s);

/*
 * La lettera O che la scansione legge al posto dello zero: «O - 200», «1O,5», «< O,5». Si corregge
 * solo nelle righe lette da una scansione, in un gruppo di cifre, O, punti e virgole; una O da sola
 * solo se è tutto il numero. La riga corretta resta da controllare.
 */

/** Nell'intervallo: ogni gruppo staccato dalle lettere; si usa solo se poi l'intervallo si legge. */
const O_NUMBER = /(?<![\p{L}\d.,])[\dOo][\dOo.,]*(?![\p{L}\d.,])/gu;
function zeroForO(text: string): string {
  return text.replace(O_NUMBER, (m) =>
    /\d/.test(m) || m.length === 1 ? m.replace(/[Oo]/g, '0') : m,
  );
}

/**
 * Nell'esito: il numero all'inizio, anche attaccato all'unità («1O,5ng/ml»). Una O senza cifre solo
 * se dopo non c'è altro che un'unità: «O Rh positivo», il gruppo sanguigno, resta com'è.
 */
function zeroLeading(text: string): string {
  const m = /^((?:[<>≤≥]=?\s*)?)([\dOo][\dOo.,]*)(.*)$/su.exec(text);
  if (!m || !/[Oo]/.test(m[2]!)) return text;
  const rest = m[3]!.trim();
  if (!/\d/.test(m[2]!) && (m[2]!.length > 1 || (rest && !UNIT_WORD.test(rest)))) return text;
  return m[1]! + m[2]!.replace(/[Oo]/g, '0') + m[3]!;
}

/** Un esito, anche con la O al posto dello zero se viene da una scansione. */
const scanValueLike = (s: string, scanned: boolean) =>
  valueLike(s) || (scanned && VALUE_START.test(zeroLeading(s)));

/** Un titolo di gruppo in maiuscolo («ESAME MICROSCOPICO SEDIMENTO»), non un dettaglio. */
function upperHeading(s: string): boolean {
  if (/^\(/.test(s)) return false;
  const letters = s.replace(/\([^)]*\)/g, '').match(/\p{L}/gu) ?? [];
  if (letters.length < 6) return false;
  return letters.filter((c) => c === c.toUpperCase()).length / letters.length >= 0.7;
}

/** Un'unità di misura stampata dopo il valore: con «/» o «%», o una delle parole più comuni. */
const UNIT_WORD =
  /^(%|‰|[µμu]?[a-zA-Z]{0,4}\/[a-zA-Z0-9µμ.^²³]+(\/[a-zA-Z0-9.]+)?|fl|fL|pg|sec\.?|s|mm\/h|mEq\/l|mmol\/l|ui\/l|u\/l|ng\/ml|g\/dl|mg\/dl|k\/ul|m\/ul|10\^\d+\/[a-zA-Z]+|ratio|indice|index|cellule\/[a-zA-Z]+|campi|\/campo)$/i;

/**
 * Le lettere che la scansione scambia nelle unità di misura: «UI/I» per «UI/l», «mg/di» per
 * «mg/dl», «Ul/l» per «UI/l». Si correggono solo le forme che non sono unità; ogni valore letto
 * resta una proposta che il medico conferma.
 */
function unitOf(u: string): string {
  return clean(u).replace(/\/I$/, '/l').replace(/\/di$/, '/dl').replace(/^Ul\//, 'UI/');
}

/** Valore e unità dalla colonna dell'esito: «5,0 K/ul», «<25,00 ng/ml», «Negativo mg/dl». */
function splitValue(text: string): { valore: string; unita?: string } {
  const t = clean(text);
  // Il numero finisce dove comincia uno spazio o l'unità: «9?» letto male resta intero, da controllare.
  const num = new RegExp(
    String.raw`^((?:[<>≤≥]=?\s*)?${NUMBER})(?=$|\s|[%‰µμa-zA-Z/])\s*(.*)$`,
  ).exec(t);
  if (num) {
    const valore = num[1]!.replace(/\s+/g, '');
    const rest = num[2]!.trim();
    return rest ? { valore, unita: unitOf(rest) } : { valore };
  }
  const words = t.split(' ');
  const last = words.at(-1)!;
  const before = words.slice(0, -1).join(' ');
  if (
    words.length > 1 &&
    (UNIT_WORD.test(last) || (QUALITATIVE.test(before) && /^[µμ]?[a-zA-Z]{1,4}$/.test(last)))
  )
    return { valore: before, unita: unitOf(last) };
  return { valore: t };
}

/** Valore e unità; da una scansione, con lo zero al posto della O se senza non c'è un numero. */
function valueOf(text: string, scanned: boolean): { valore: string; unita?: string; zero?: true } {
  const v = splitValue(text);
  if (!scanned || QUALITATIVE.test(v.valore)) return v;
  const z = zeroLeading(text);
  const fixed = z === text ? null : splitValue(z);
  return fixed && VALUE_START.test(fixed.valore) ? { ...fixed, zero: true } : v;
}

const BOUND = new RegExp(String.raw`^${NUMBER}$`);
const RANGE = new RegExp(String.raw`^(${NUMBER})\s*[-–—÷]\s*(${NUMBER})(?:\s*\([^)]*\))?$`);
/** Due numeri e nient'altro: il trattino fra i due che la scansione non ha letto, se il primo è minore. */
const BARE_RANGE = new RegExp(String.raw`^(${NUMBER})\s+(${NUMBER})(?:\s*\([^)]*\))?$`);

const ONE_SIDED = new RegExp(String.raw`^(<=|>=|<|>|≤|≥)\s*(${NUMBER})(?:\s*\([^)]*\))?$`);

/** Minimo e massimo di un intervallo scritto in una delle forme che si confrontano. */
function boundsOf(t: string): Pick<ReadLabRow, 'minimo' | 'massimo'> | null {
  const r = RANGE.exec(t);
  if (r && r[1]!.length <= MAX_BOUND && r[2]!.length <= MAX_BOUND)
    return { minimo: r[1]!, massimo: r[2]! };
  const b = BARE_RANGE.exec(t);
  const [lo, hi] = b ? [labNumber(b[1]), labNumber(b[2])] : [null, null];
  if (b && lo !== null && hi !== null && lo < hi && b[2]!.length <= MAX_BOUND)
    return { minimo: b[1]!, massimo: b[2]! };
  const o = ONE_SIDED.exec(t);
  if (o && o[2]!.length <= MAX_BOUND && BOUND.test(o[2]!))
    return o[1]!.startsWith('<') || o[1] === '≤' ? { massimo: o[2]! } : { minimo: o[2]! };
  return null;
}

/**
 * L'intervallo stampato: «4,0 - 11,0» dà minimo e massimo; «< 45» o «≤ 64» il massimo, «> 60» il
 * minimo; una nota fra parentesi in fondo («(AMD-SID)») resta sul referto allegato. Ogni altra
 * forma, e un intervallo su più righe, resta un testo e non si confronta (D369).
 */
function splitReference(
  lines: string[],
  scanned = false,
): Pick<ReadLabRow, 'minimo' | 'massimo' | 'intervallo' | 'incerto'> {
  const parts = lines.map(clean).filter((s) => s && !PUNCTUATION_ONLY.test(s));
  if (parts.length === 0) return {};
  if (parts.length === 1) {
    const t = parts[0]!;
    const found = boundsOf(t);
    if (found) return found;
    // Dalla scansione, la O al posto dello zero («O - 200»): la riga resta da controllare.
    const z = scanned ? zeroForO(t) : t;
    const fixed = z === t ? null : boundsOf(z);
    if (fixed) return { ...fixed, incerto: true };
  }
  let text = parts[0]!;
  for (const p of parts.slice(1)) text += (/:$/.test(text) ? ' ' : '; ') + p;
  return { intervallo: text };
}

/** Il nome del gruppo davanti al nome dell'esame, senza le parentesi (il campione, il metodo). */
const shortHeading = (h: string) =>
  clean(h.replace(/\([^)]*\)/g, ' '))
    .replace(/[:\-–—\s]+$/, '')
    .trim();

function withHeading(heading: string | null, name: string): string {
  if (!heading) return name;
  const short = shortHeading(heading);
  if (!short) return name;
  const first = short.split(' ')[0]!.toLowerCase();
  if (name.toLowerCase().includes(first) || short.toLowerCase().includes(name.toLowerCase()))
    return name;
  return `${short}: ${name}`;
}

const truncate = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 1)}…`);

/* Intestazione del referto ---------------------------------------------------------------- */

const CF_RE =
  /\b[A-Z]{6}[0-9LMNPQRSTUV]{2}[ABCDEHLMPRST][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]\b/g;
const CF_LABEL = /codice\s*fiscale|cod\.?\s*fisc|\bc\.\s*f\.?|\bcf\b/i;
const SIGNER = /firma|firmat|direttore|dott\.|dott\b|dr\.|dr\b|medico\s+refertante|validat/i;

/** Il codice fiscale del paziente: quello con l'etichetta, non quello di chi firma. */
function fiscalCodeOf(lines: Line[]): string | null {
  const score = new Map<string, number>();
  for (const l of lines) {
    if (SIGNER.test(l.text)) continue;
    const upper = l.text.toUpperCase();
    for (const m of upper.matchAll(CF_RE))
      score.set(m[0], (score.get(m[0]) ?? 0) + (CF_LABEL.test(l.text) ? 10 : 1));
  }
  let best: string | null = null;
  for (const [cf, s] of score) if (best === null || s > score.get(best)!) best = cf;
  return best;
}

const DATE = String.raw`(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})`;
const DATE_LABELS: RegExp[] = [
  new RegExp(String.raw`data\s+(?:del\s+)?referto\s*[:.]?\s*(?:del\s+)?${DATE}`, 'i'),
  new RegExp(String.raw`referto\s+del\s*[:.]?\s*${DATE}`, 'i'),
  new RegExp(String.raw`(?:data\s+di\s+)?refertazione\s*[:.]?\s*(?:del\s+)?${DATE}`, 'i'),
  new RegExp(String.raw`refertat[oa]\s+(?:il\s+)?${DATE}`, 'i'),
  new RegExp(String.raw`prelievo\s*(?:del|eseguito\s+il)?\s*[:.]?\s*${DATE}`, 'i'),
  new RegExp(String.raw`data\s+(?:del\s+)?prelievo\s*[:.]?\s*${DATE}`, 'i'),
  new RegExp(String.raw`accettazione\s*[:.]?\s*(?:del\s+)?${DATE}`, 'i'),
];

function isoDate(d: string, m: string, y: string): string | null {
  const year = y.length === 2 ? 2000 + Number(y) : Number(y);
  const month = Number(m);
  const day = Number(d);
  if (year < 1900 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1) return null;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function reportDateOf(lines: Line[]): string | null {
  for (const re of DATE_LABELS)
    for (const l of lines) {
      const m = re.exec(l.text);
      const iso = m ? isoDate(m[1]!, m[2]!, m[3]!) : null;
      if (iso) return iso;
    }
  return null;
}

const LAB_NAME =
  /laborator|analisi\s+clinich|patologia\s+clinica|centro\s+(?:diagnostic|medic|analisi)|poliambulator|casa\s+di\s+cura|ospedal|azienda\s+(?:ospedalier|sanitari)/i;

/* Lettura --------------------------------------------------------------------------------- */

interface Draft {
  row: ReadLabRow;
  refLines: string[];
  /** L'esito è stato letto da una scansione. */
  scanned?: boolean;
}

const decimals = (s: string) => /[.,](\d+)$/.exec(s)?.[1]?.length ?? 0;

/**
 * Un valore letto da una scansione con un numero di decimali diverso da quello dei limiti
 * dell'intervallo («17» con «0,0 - 6,0»): la virgola può essere andata persa. È un controllo della
 * lettura, non del valore: la riga resta com'è, segnata da controllare.
 */
function decimalsDiffer(row: ReadLabRow): boolean {
  const v = /^(?:[<>≤≥]=?\s*)?(\d+(?:[.,]\d+)*)$/.exec(row.valore)?.[1];
  const bounds = [row.minimo, row.massimo].filter((b): b is string => !!b);
  if (!v || bounds.length === 0) return false;
  const d = new Set(bounds.map(decimals));
  return d.size === 1 && !d.has(decimals(v));
}

/** Legge il referto: righe, codice fiscale, data e laboratorio, con gli avvisi per il medico. */
export function readLabReport(items: readonly PlacedText[]): LabReportReading {
  const lines = buildLines(items);
  const avvisi: string[] = [];
  const drafts: Draft[] = [];
  const headerArea: Line[] = [];

  let cols: Columns | null = null;
  let sawHeader = false;
  for (const page of [...new Set(lines.map((l) => l.page))]) {
    const own = lines.filter((l) => l.page === page);
    const hIdx = own.findIndex((l) => headerOf(l) !== null);
    if (hIdx >= 0) {
      cols = headerOf(own[hIdx]!);
      sawHeader = true;
    }
    headerArea.push(...own.slice(0, Math.max(hIdx, 0)));
    let region = hIdx >= 0 ? own.slice(hIdx + 1) : own;
    const footer = region.findIndex((l) => FOOTER.test(l.text));
    if (footer >= 0) {
      headerArea.push(...region.slice(footer));
      region = region.slice(0, footer);
    }
    if (cols) readTable(region, cols, hIdx < 0, drafts);
    else readLoose(region, drafts);
  }

  if (!sawHeader && drafts.length > 0)
    avvisi.push(
      'Il referto non ha la riga «Esame, Esito, Valori di riferimento»: controlla con più attenzione nomi e valori.',
    );

  // Lo stesso esame due volte con unità diverse (i neutrofili in numero e in percentuale): l'unità
  // nel nome, perché nella tabella degli esami le due righe restino distinte.
  const byName = new Map<string, Draft[]>();
  for (const d of drafts) {
    const k = d.row.esame.toLowerCase();
    byName.set(k, [...(byName.get(k) ?? []), d]);
  }
  for (const group of byName.values())
    if (group.length > 1 && new Set(group.map((d) => d.row.unita ?? '')).size === group.length)
      for (const d of group) if (d.row.unita) d.row.esame = `${d.row.esame} (${d.row.unita})`;

  const righe = drafts.map((d) => {
    const row = { ...d.row, ...splitReference(d.refLines, d.scanned) };
    if (d.scanned && decimalsDiffer(row)) row.incerto = true;
    row.esame = truncate(row.esame, MAX_NAME);
    if (row.valore.length > MAX_VALUE) {
      row.valore = truncate(row.valore, MAX_VALUE);
      row.incerto = true;
    }
    if (row.intervallo && row.intervallo.length > MAX_INTERVAL) {
      row.intervallo = truncate(row.intervallo, MAX_INTERVAL);
      row.incerto = true;
    }
    if (!row.incerto) delete row.incerto;
    return row;
  });

  if (righe.length > LAB_RESULTS_MAX) {
    avvisi.push(
      `Il referto ha ${righe.length} esami: si registrano i primi ${LAB_RESULTS_MAX}; gli altri si scrivono in un secondo momento.`,
    );
    righe.length = LAB_RESULTS_MAX;
  }
  if (righe.length === 0)
    avvisi.push('Nessun esame riconosciuto nel referto: scrivi i valori a mano.');
  const incerti = righe.filter((r) => r.incerto).length;
  if (incerti > 0)
    avvisi.push(
      incerti === 1
        ? 'Un valore letto non è sicuro: è segnato da controllare.'
        : `${incerti} valori letti non sono sicuri: sono segnati da controllare.`,
    );

  const cf = fiscalCodeOf(lines);
  if (!cf)
    avvisi.push('Il codice fiscale non è sul referto: controlla che sia di questo paziente.');
  else if (!checkFiscalCode(cf).valid)
    avvisi.push(`Il codice fiscale letto (${cf}) non è valido: controlla il referto.`);
  const dataReferto = reportDateOf([...headerArea, ...lines]);
  if (!dataReferto) avvisi.push('La data del referto non è stata trovata: scrivila a mano.');
  const firstPage = lines.filter((l) => l.page === lines[0]?.page);
  const labLine =
    headerArea.find((l) => LAB_NAME.test(l.text)) ?? firstPage.find((l) => LAB_NAME.test(l.text));

  return {
    righe,
    codiceFiscale: cf,
    dataReferto,
    laboratorio: labLine ? truncate(labLine.text, MAX_NAME) : null,
    avvisi,
  };
}

/** Le righe della tabella sotto l'intestazione (o di una pagina che la continua). */
function readTable(region: Line[], cols: Columns, continued: boolean, drafts: Draft[]) {
  const deltas = region
    .slice(1)
    .map((l, i) => l.y - region[i]!.y)
    .filter((d) => d > 0);
  const spacing = median(deltas) || cols.height * 1.2;
  let heading: { text: string; x: number } | null = null;
  let pending: Array<{ text: string; x: number }> = [];
  let last: Draft | null = null;
  // Una pagina senza l'intestazione ripetuta: le righe iniziano dal primo esame con un valore.
  let started = !continued;
  for (let i = 0; i < region.length; i++) {
    const line = region[i]!;
    const gap = i > 0 && line.y - region[i - 1]!.y > 1.6 * spacing;
    if (PUNCTUATION_ONLY.test(line.text)) continue;
    const parts: Record<Column, Cell[]> = { name: [], result: [], unit: [], ref: [] };
    for (const c of line.cells) {
      if (PUNCTUATION_ONLY.test(c.text)) continue;
      parts[columnOf(c, cols)].push(c);
    }
    // Un valore centrato che comincia prima della colonna dell'esito: l'ultima cella del nome.
    if (parts.result.length === 0 && parts.name.length > 1 && valueLike(parts.name.at(-1)!.text))
      parts.result.push(parts.name.pop()!);
    const join = (cs: Cell[]) => clean(cs.map((c) => c.text).join(' '));
    const name = join(parts.name);
    const result = join(parts.result);
    // Uno spazio vuoto chiude il gruppo di sopra, tranne che per un esame rientrato rispetto al nome
    // del gruppo, e tranne fra il nome del gruppo e il suo primo esame: la scansione non legge le
    // righe con il solo punto che alcuni laboratori stampano fra gli esami di un gruppo.
    const indented = heading !== null && (parts.name[0]?.x ?? 0) > heading.x + 0.5 * cols.height;
    if (gap) {
      if ((last || !result) && !(result && indented)) {
        heading = null;
        pending = [];
      }
      last = null;
    }
    const scanned = parts.result.some((c) => c.ocr);
    if (!started) {
      if (!(name && result && scanValueLike(result, scanned))) continue;
      started = true;
    }
    if (result) {
      if (!name) continue; // un testo nella colonna dell'esito senza esame: firme, note
      if (pending.length) {
        heading = pending[0]!;
        pending = [];
      }
      const low = [...parts.result, ...parts.unit, ...parts.ref].some((c) => c.low);
      const v = valueOf(result, scanned);
      const unitCol = join(parts.unit);
      const esame =
        /:$/.test(name) && last
          ? `${shortHeading(last.row.esame)}: ${name.replace(/:$/, '').trim()}`
          : withHeading(heading?.text ?? null, name);
      const unita = unitCol ? unitOf(unitCol) : v.unita;
      const row: ReadLabRow = { esame, valore: v.valore, pagina: line.page };
      if (unita) row.unita = truncate(unita, MAX_UNIT);
      if (low || v.zero) row.incerto = true;
      last = { row, refLines: parts.ref.length ? [join(parts.ref)] : [], scanned };
      drafts.push(last);
    } else if (parts.ref.length || parts.unit.length) {
      // L'intervallo che continua sulla riga sotto (anche accanto al metodo).
      if (last && parts.ref.length) {
        last.refLines.push(join(parts.ref));
        if (parts.ref.some((c) => c.low)) last.row.incerto = true;
      }
    } else if (name) {
      if (last && !upperHeading(name)) continue; // metodo, descrizione o nota dell'esame di sopra
      if (last) {
        // Un titolo in maiuscolo subito sotto un esame apre un gruppo nuovo.
        last = null;
        heading = null;
        pending = [];
      }
      pending.push({ text: name, x: parts.name[0]!.x });
    }
  }
}

/** Senza intestazione: le righe con un nome e poi un valore, l'unità e l'intervallo. */
function readLoose(region: Line[], drafts: Draft[]) {
  for (const line of region) {
    const cells = line.cells.filter((c) => !PUNCTUATION_ONLY.test(c.text));
    const v = cells.findIndex((c, i) => i > 0 && scanValueLike(c.text, c.ocr));
    if (v < 1) continue;
    const name = clean(
      cells
        .slice(0, v)
        .map((c) => c.text)
        .join(' '),
    );
    if (!/[a-zA-Zà-ú]{2}/.test(name)) continue;
    const value = valueOf(cells[v]!.text, cells[v]!.ocr);
    let rest = cells.slice(v + 1);
    let unita = value.unita;
    if (!unita && rest[0] && UNIT_WORD.test(rest[0].text)) {
      unita = unitOf(rest[0].text);
      rest = rest.slice(1);
    }
    const row: ReadLabRow = { esame: name, valore: value.valore, pagina: line.page };
    if (unita) row.unita = truncate(unita, MAX_UNIT);
    if (value.zero || cells.slice(v).some((c) => c.low)) row.incerto = true;
    drafts.push({
      row,
      refLines: rest.length ? [clean(rest.map((c) => c.text).join(' '))] : [],
      scanned: cells.slice(v).some((c) => c.ocr),
    });
  }
}

/* Dal PDF e dal riconoscimento ------------------------------------------------------------ */

/** Un pezzo di testo di pdf.js (`getTextContent`): la stringa e la sua matrice. */
export interface PdfTextItem {
  str: string;
  transform: number[];
  width: number;
  height: number;
}

/** I pezzi di una pagina di pdf.js, con l'altezza della pagina in punti (y dal basso → dall'alto). */
export function placedFromPdf(
  page: number,
  pageHeight: number,
  items: readonly unknown[],
): PlacedText[] {
  const out: PlacedText[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== 'object' || typeof (raw as PdfTextItem).str !== 'string') continue;
    const it = raw as PdfTextItem;
    if (!it.str.trim() || !Array.isArray(it.transform)) continue;
    const [, , c = 0, d = 0, e = 0, f = 0] = it.transform;
    const size = Math.hypot(c, d) || it.height || 10;
    out.push({ page, x: e, y: pageHeight - f, width: it.width, height: size, text: it.str });
  }
  return out;
}

/** Una parola riconosciuta da Tesseract, con il riquadro in pixel. */
export interface OcrWord {
  text: string;
  confidence: number;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}

/** Una riga riconosciuta da Tesseract: le sue parole e la linea su cui poggiano. */
export interface OcrLine {
  words: readonly OcrWord[];
  baseline?: { x0: number; y0: number; x1: number; y1: number } | null;
}

/**
 * Le righe riconosciute in una pagina, nella stessa forma dei pezzi del PDF. Ogni parola prende
 * l'altezza della linea su cui poggia la sua riga: le parentesi e le lettere che scendono sotto la
 * riga («(Sr)», «mg/dl») non la spostano su una riga diversa da quella del nome.
 */
export function placedFromOcr(page: number, lines: readonly OcrLine[]): PlacedText[] {
  const out: PlacedText[] = [];
  for (const line of lines) {
    const b = line.baseline;
    for (const w of line.words) {
      if (!w.text.trim()) continue;
      const mid = (w.bbox.x0 + w.bbox.x1) / 2;
      const base =
        b && b.x1 !== b.x0 ? b.y0 + ((b.y1 - b.y0) * (mid - b.x0)) / (b.x1 - b.x0) : w.bbox.y1;
      out.push({
        page,
        x: w.bbox.x0,
        y: base,
        width: Math.max(w.bbox.x1 - w.bbox.x0, 1),
        height: Math.max(base - w.bbox.y0, 1),
        text: w.text,
        confidence: w.confidence,
      });
    }
  }
  return out;
}

/** Una pagina del PDF senza testo (o quasi) è una scansione: si riconosce. */
export const SCANNED_PAGE_CHARS = 20;
