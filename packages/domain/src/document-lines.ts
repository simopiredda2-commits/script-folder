import type { PlacedText } from './lab-reading';

/**
 * Le righe di un documento impaginato (D379, D386): un PDF con il testo, letto dal servizio, o una
 * scansione riconosciuta nel browser (D370). Dai pezzi di testo con la loro posizione si
 * ricompongono le righe, poi i titoli (dal carattere più grande), il rientro (dal margine più
 * frequente) e le righe spezzate (più vicine fra loro dello spazio fra due paragrafi). Le stesse
 * regole per il servizio e per il browser: una cartella in PDF e la stessa scansionata danno le
 * stesse righe, a meno degli errori del riconoscimento.
 */

/** Un pezzo del documento, nell'ordine di lettura: un titolo (1 il più grande) o una riga. */
export type DocBlock =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'line'; text: string; indent: number; item: boolean };

/**
 * Una riga della pagina: `y` dall'alto in basso, `x` e `end` dove comincia e dove finisce, `size` la
 * grandezza del carattere.
 */
export interface PageLine {
  page: number;
  y: number;
  x: number;
  end: number;
  size: number;
  text: string;
}

const round = (v: number, step: number) => Math.round(v / step) * step;

/** Il valore più frequente (a parità, il primo incontrato). */
function mode(values: number[]): number {
  const counts = new Map<number, number>();
  let best = values[0] ?? 0;
  for (const v of values) {
    const n = (counts.get(v) ?? 0) + 1;
    counts.set(v, n);
    if (n > (counts.get(best) ?? 0)) best = v;
  }
  return best;
}

const median = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)]! : 0;
};

/**
 * Dai pezzi alle righe: stessa pagina e stessa altezza (entro quattro decimi del carattere). I
 * pezzi di un PDF possono spezzare una parola, quindi lo spazio si mette solo dove c'è distanza
 * (`spaces: 'gap'`); le parole riconosciute da una scansione sono sempre separate (`'always'`). La
 * grandezza di una riga è il carattere più grande del PDF, o la mediana delle parole riconosciute.
 */
export function pageLines(
  items: readonly PlacedText[],
  options: { spaces: 'gap' | 'always'; size: 'max' | 'median' },
): PageLine[] {
  const sorted = [...items]
    .filter((i) => i.text)
    .sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x);
  const out: PageLine[] = [];
  let group: PlacedText[] = [];
  const flush = () => {
    if (!group.length) return;
    const parts = group.sort((a, b) => a.x - b.x);
    let text = '';
    let end = Number.NEGATIVE_INFINITY;
    for (const p of parts) {
      const gap = p.x - end > p.height * 0.2;
      if (text && !/\s$/.test(text) && !/^\s/.test(p.text) && (options.spaces === 'always' || gap))
        text += ' ';
      text += p.text;
      end = p.x + p.width;
    }
    const sizes = parts.filter((p) => p.text.trim()).map((p) => p.height);
    const t = text.replace(/\s+/g, ' ').trim();
    if (t)
      out.push({
        page: parts[0]!.page,
        y: median(parts.map((p) => p.y)),
        x: parts[0]!.x,
        end: Math.max(...parts.map((p) => p.x + p.width)),
        size: round(options.size === 'max' ? Math.max(0, ...sizes) : median(sizes), 0.5),
        text: t,
      });
    group = [];
  };
  for (const it of sorted) {
    const first = group[0];
    if (
      first &&
      (first.page !== it.page || Math.abs(first.y - it.y) > Math.max(first.height, it.height) * 0.4)
    )
      flush();
    group.push(it);
  }
  flush();
  return out;
}

const STARTS_ITEM = /^[-–•·*▪◦]\s+/;
const STARTS_NOTE = /^note\s*:/i;

/**
 * Dalle righe ai pezzi del documento. Le righe ripetute nella stessa posizione su più pagine
 * (intestazioni e piedi, anche con il numero di pagina) si tolgono. Con `headings`, i titoli sono
 * le righe con il carattere più grande del testo, ordinate per grandezza (le scansioni non li
 * usano: la grandezza riconosciuta non è precisa, e i titoli si riconoscono poi dal testo). Una
 * riga che segue la precedente più da vicino dello spazio fra due paragrafi è la stessa che
 * continua; a cavallo di una pagina, se non comincia una voce o una nota e se la riga prima arriva
 * al margine destro.
 */
export function pageLinesToBlocks(
  input: readonly PageLine[],
  options: { headings: boolean },
): DocBlock[] {
  let lines = [...input];
  const pages = new Set(lines.map((l) => l.page)).size;
  if (pages > 1) {
    const key = (l: PageLine) => `${Math.round(l.y)}|${l.text.replace(/\d+/g, '#')}`;
    const where = new Map<string, Set<number>>();
    for (const l of lines) where.set(key(l), (where.get(key(l)) ?? new Set()).add(l.page));
    lines = lines.filter((l) => where.get(key(l))!.size < Math.max(2, pages * 0.5));
  }
  if (!lines.length) return [];
  const weighted: number[] = [];
  for (const l of lines)
    for (let i = 0; i < Math.min(l.text.length, 200); i++) weighted.push(l.size);
  const body = mode(weighted);
  const headingSizes = options.headings
    ? [...new Set(lines.map((l) => l.size))].filter((s) => s >= body + 1).sort((a, b) => b - a)
    : [];
  const level = (l: PageLine) => headingSizes.indexOf(l.size) + 1;
  const margin = mode(lines.filter((l) => !level(l)).map((l) => round(l.x, 1)));
  // Il margine destro di ogni pagina: una riga che ci arriva vicino può continuare sulla pagina dopo.
  const right = new Map<number, number>();
  for (const l of lines) if (!level(l)) right.set(l.page, Math.max(right.get(l.page) ?? 0, l.end));
  const full = (l: PageLine) => l.end >= (right.get(l.page) ?? 0) - body * 6;
  const gaps: number[] = [];
  // Per ogni passo, se la riga sopra arriva al margine destro.
  const fullBefore: boolean[] = [];
  for (let i = 1; i < lines.length; i++) {
    const a = lines[i - 1]!;
    const b = lines[i]!;
    if (a.page === b.page && !level(a) && !level(b)) {
      const g = round(b.y - a.y, 0.5);
      if (g >= body * 0.8 && g <= body * 3) {
        gaps.push(g);
        fullBefore.push(full(a));
      }
    }
  }
  const paragraph = mode(gaps);
  const repeated = gaps.filter((g) => gaps.indexOf(g) !== gaps.lastIndexOf(g));
  const wrap = Math.min(...(repeated.length ? repeated : gaps));
  let threshold = gaps.length && paragraph - wrap >= body * 0.15 ? (wrap + paragraph) / 2 : 0;
  if (!threshold && gaps.length) {
    // In un testo lungo le righe andate a capo possono essere più dei paragrafi (D388): il passo più
    // frequente è allora quello delle righe a capo, se la riga sopra arriva per lo più al margine
    // destro, e i paragrafi hanno il passo più largo che si ripete, se la riga sopra per lo più non
    // ci arriva (finisce un paragrafo). Righe brevi, anche a gruppi più distanziati, restano
    // paragrafi, come prima.
    const wider = repeated.filter((g) => g - wrap >= body * 0.15);
    const step = mode(wider);
    const fullAt = (g: number) => {
      const at = fullBefore.filter((_, i) => gaps[i] === g);
      return at.filter(Boolean).length / Math.max(1, at.length);
    };
    if (wider.length && fullAt(wrap) > 0.5 && fullAt(step) < 0.5) threshold = (wrap + step) / 2;
  }
  const out: DocBlock[] = [];
  let prev: PageLine | null = null;
  for (const l of lines) {
    const lv = level(l);
    if (lv) {
      out.push({ kind: 'heading', level: lv, text: l.text });
      prev = null;
      continue;
    }
    const last = out[out.length - 1];
    // Sulla stessa pagina decide la distanza, anche se la riga comincia con « - » (una voce
    // spezzata proprio sul separatore delle parti); a cavallo di una pagina, solo se non comincia
    // una voce e se la riga prima arriva al margine destro, cioè è stata spezzata. Una nota resta
    // una nota.
    const continues =
      threshold > 0 &&
      prev !== null &&
      last?.kind === 'line' &&
      !STARTS_NOTE.test(l.text) &&
      (l.page === prev.page
        ? l.y - prev.y < threshold
        : l.page === prev.page + 1 && !STARTS_ITEM.test(l.text) && full(prev));
    // Una riga spezzata dopo «/» continua senza spazio («mg/» e «dl»).
    if (continues && last?.kind === 'line')
      last.text += `${last.text.endsWith('/') ? '' : ' '}${l.text}`;
    else
      out.push({
        kind: 'line',
        text: l.text,
        indent: l.x - margin > body * 0.8 ? 1 : 0,
        item: false,
      });
    prev = l;
  }
  return out;
}

/**
 * I pezzi come testo, nella forma che il lettore dei documenti di testo riconosce: «#» per i
 * titoli, quattro spazi per il rientro, «- » per le voci di elenco.
 */
export function blocksToText(blocks: readonly DocBlock[]): string {
  return blocks
    .map((b) =>
      b.kind === 'heading'
        ? `${'#'.repeat(Math.min(6, Math.max(1, b.level)))} ${b.text}`
        : `${b.indent ? '    ' : ''}${b.item && !STARTS_ITEM.test(b.text) ? '- ' : ''}${b.text}`,
    )
    .join('\n');
}
