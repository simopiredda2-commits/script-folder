import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type {
  CertificateTemplate,
  FilledFormBox,
  FilledFormText,
  IssuedOfficialForm,
  OfficialFormSpot,
} from '@mmg/domain';
import {
  degrees,
  drawObject,
  PDFCheckBox,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRadioGroup,
  PDFRef,
  PDFStream,
  PDFTextField,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  StandardFonts,
  translate,
  type PDFFont,
  type PDFPage,
  type PDFWidgetAnnotation,
} from 'pdf-lib';
import { officialFormPath } from './catalog';

/**
 * Certificati stampati sul modulo ufficiale di un ente (D321), come il Mod. 500 – Medico
 * dell'INAIL: il PDF dell'ente non si riscrive. Il programma scrive i testi nei suoi campi e segna
 * le sue caselle con l'aspetto «segnato» che il modulo stesso prevede; poi i campi diventano parte
 * della pagina, così il certificato stampato non si cambia più. Il testo nei campi è in Helvetica,
 * il carattere standard del PDF. Un modulo senza campi, come una scansione, si compila per
 * posizione (D452): i testi nei loro punti della pagina e una X nelle caselle.
 */

/** Dimensioni del carattere provate, dalla più grande: il testo usa la prima con cui entra. */
const SIZES = [10, 9, 8, 7];
/** Margine interno dei campi di testo, come lo calcola pdf-lib (1 punto più il bordo), e 1 di scarto. */
const INNER = 1;
const SAFETY = 1;
/** Bit dei campi di testo su più righe (PDF 32000-1, tabella 228). */
const MULTILINE = 1 << 12;
/** Annotazione nascosta (PDF 32000-1, tabella 165). */
const HIDDEN = 1 << 1;
/** La X delle caselle di un modulo senza campi: Helvetica grassetto di 9 punti, centrata (D452). */
const MARK_SIZE = 9;

interface TextGeometry {
  kind: 'text';
  width: number;
  height: number;
  maxLen: number | null;
  multiline: boolean;
}
interface ButtonGeometry {
  kind: 'button';
  states: Set<string>;
}
type FieldGeometry = TextGeometry | ButtonGeometry;

/**
 * Il modulo di un certificato non c'è più nel programma, o non è lo stesso file: un certificato
 * rilasciato non si ristampa su un altro modulo.
 */
export class MissingOfficialForm extends Error {}

/** I byte del modulo, controllati con l'impronta del modello o del certificato rilasciato. */
export function officialFormBytes(file: string, sha256: string): Uint8Array {
  let bytes: Uint8Array;
  try {
    bytes = readFileSync(officialFormPath(file));
  } catch {
    throw new MissingOfficialForm(`Il modulo ufficiale ${file} non c'è`);
  }
  const actual = createHash('sha256').update(bytes).digest('hex');
  if (actual !== sha256)
    throw new MissingOfficialForm(
      `Il modulo ufficiale ${file} non ha l'impronta attesa: ${actual}`,
    );
  return bytes;
}

/** Il testo che il carattere sa scrivere: gli altri caratteri diventano «?»; gli a capo restano. */
function safe(font: PDFFont, text: string): string {
  const set = new Set(font.getCharacterSet());
  return [...text].map((c) => (c === '\n' || set.has(c.codePointAt(0)!) ? c : '?')).join('');
}

/** Il riquadro di una pagina del modulo, in punti. */
interface PageBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

const geometryCache = new Map<
  string,
  Promise<{ fields: Map<string, FieldGeometry>; pages: PageBox[]; font: PDFFont }>
>();

/**
 * I campi del modulo con le loro misure, le pagine e il carattere per misurare i testi. Si leggono
 * una volta.
 */
function geometryOf(file: string, sha256: string) {
  const key = `${file}\u0000${sha256}`;
  let cached = geometryCache.get(key);
  if (!cached) {
    cached = (async () => {
      const doc = await PDFDocument.load(officialFormBytes(file, sha256));
      const font = await doc.embedFont(StandardFonts.Helvetica);
      const fields = new Map<string, FieldGeometry>();
      for (const field of doc.getForm().getFields()) {
        const widgets = field.acroField.getWidgets();
        if (field instanceof PDFTextField && widgets.length === 1) {
          const w = widgets[0]!;
          const r = w.getRectangle();
          const border = w.getBorderStyle()?.getWidth() ?? 0;
          const pad = (border + INNER) * 2;
          const flags = field.acroField.getFlags();
          fields.set(field.getName(), {
            kind: 'text',
            width: r.width - pad - SAFETY,
            height: r.height - pad,
            maxLen: field.getMaxLength() ?? null,
            multiline: (flags & MULTILINE) !== 0,
          });
        } else if (field instanceof PDFRadioGroup || field instanceof PDFCheckBox) {
          fields.set(field.getName(), {
            kind: 'button',
            states: new Set(widgets.map((w) => onState(w)).filter((s): s is string => !!s)),
          });
        }
      }
      const pages = doc.getPages().map((p) => p.getMediaBox());
      return { fields, pages, font };
    })();
    // Un errore non si ricorda: la volta dopo il modulo si rilegge.
    cached.catch(() => geometryCache.delete(key));
    geometryCache.set(key, cached);
  }
  return cached;
}

/** Il nome dello stato «segnato» di una casella o di un pulsante di scelta. */
function onState(w: PDFWidgetAnnotation): string | null {
  const on = w.getOnValue();
  return on ? on.decodeText() : null;
}

/**
 * Che cosa non va fra il modello e il PDF del modulo: campi e caselle che il PDF non ha, punti fuori
 * dalle sue pagine (D452).
 */
export async function officialFormIssues(t: CertificateTemplate): Promise<string[]> {
  const form = t.officialForm;
  if (!form) return [];
  const out: string[] = [];
  let fields: Map<string, FieldGeometry>;
  let pages: PageBox[];
  try {
    ({ fields, pages } = await geometryOf(form.file, form.sha256));
  } catch (e) {
    return [`Modulo ufficiale: ${e instanceof Error ? e.message : String(e)}`];
  }
  const inside = (s: OfficialFormSpot) => {
    const p = pages[s.page - 1];
    return (
      !!p &&
      s.x >= p.x &&
      s.x + (s.width ?? 0) <= p.x + p.width &&
      s.y >= p.y &&
      s.y <= p.y + p.height
    );
  };
  const outside = (what: string, s: OfficialFormSpot) =>
    `Modulo ufficiale, ${what}: il punto (${s.x}, ${s.y}) è fuori dalla pagina ${s.page} che si stampa`;
  for (const n of form.pages ?? [])
    if (n > pages.length) out.push(`Modulo ufficiale: il PDF non ha la pagina ${n}`);
  // Si scrive solo sulle pagine che si stampano.
  const printed = (s: OfficialFormSpot) => !form.pages || form.pages.includes(s.page);
  for (const x of form.texts)
    for (const s of x.spots ?? [])
      if (!inside(s) || !printed(s)) out.push(outside(`«${x.label}»`, s));
  for (const m of form.marks)
    for (const s of m.spots ?? [])
      if (!inside(s) || !printed(s)) out.push(outside(`caselle di «${m.when.field}»`, s));
  for (const x of form.texts)
    for (const name of x.fields) {
      const g = fields.get(name);
      if (g?.kind !== 'text')
        out.push(`Modulo ufficiale: il PDF non ha il campo di testo «${name}»`);
    }
  for (const m of form.marks)
    for (const b of m.boxes) {
      const g = fields.get(b.field);
      if (g?.kind !== 'button' || !g.states.has(b.state))
        out.push(
          `Modulo ufficiale: il PDF non ha la casella «${b.field}» con lo stato «${b.state}»`,
        );
    }
  return out;
}

interface Line {
  slot: number;
  width: number;
  /** I caratteri che la riga accetta: quelli del campo, se il campo è di una riga sola. */
  chars: number;
}

/**
 * Un testo nei campi del modulo, con una dimensione del carattere: le parole vanno a capo nel campo
 * dopo, come sulle righe di carta; un a capo del testo comincia una riga nuova. Null se non entra:
 * troppe righe, una parola più larga di una riga, o più caratteri di quanti il campo ne accetta.
 */
function fit(text: string, slots: TextGeometry[], font: PDFFont, size: number): string[] | null {
  const lineHeight = font.heightAtSize(size) * 1.2;
  const lines: Line[] = slots.flatMap((g, slot) =>
    Array.from(
      { length: g.multiline ? Math.max(1, Math.floor(g.height / lineHeight)) : 1 },
      () => ({
        slot,
        width: g.width,
        chars: !g.multiline && g.maxLen !== null ? g.maxLen : Infinity,
      }),
    ),
  );
  if (!lines.length) return null;
  const out = lines.map(() => '');
  const width = (s: string) => font.widthOfTextAtSize(s, size);
  const fits = (s: string, line: Line) => s.length <= line.chars && width(s) <= line.width;
  let cursor = 0;
  let started = false;
  for (const paragraph of text.split('\n')) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (!words.length) continue;
    // Un paragrafo nuovo comincia su una riga nuova.
    if (started) cursor += 1;
    started = true;
    if (cursor >= lines.length) return null;
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (fits(candidate, lines[cursor]!)) {
        current = candidate;
        continue;
      }
      if (!current) return null;
      out[cursor] = current;
      cursor += 1;
      if (cursor >= lines.length || !fits(word, lines[cursor]!)) return null;
      current = word;
    }
    out[cursor] = current;
  }
  const texts = slots.map((_, slot) =>
    lines
      .map((l, i) => (l.slot === slot ? out[i]! : null))
      .filter((l): l is string => l !== null)
      .join('\n')
      .replace(/\n+$/, ''),
  );
  const tooLong = (s: string, i: number) => {
    const max = slots[i]!.maxLen;
    return max !== null && s.length > max;
  };
  if (texts.some(tooLong)) return null;
  return texts;
}

/**
 * I testi del modulo compilato, impaginati nei campi del PDF (D321) o nei punti di un modulo senza
 * campi, ognuno una riga (D452): per ogni campo o punto il testo e la dimensione del carattere. I
 * testi che non entrano tornano come problemi da correggere prima del rilascio, con il nome del
 * campo sul modulo.
 */
export async function layoutOfficialForm(
  t: CertificateTemplate,
  filled: { texts: FilledFormText[]; boxes: FilledFormBox[]; marks?: OfficialFormSpot[] },
): Promise<{ form: IssuedOfficialForm; problems: string[] }> {
  const form = t.officialForm;
  if (!form) throw new Error(`Il modello ${t.key} non ha un modulo ufficiale`);
  const { fields, font } = await geometryOf(form.file, form.sha256);
  const texts: IssuedOfficialForm['texts'] = [];
  const spotted: NonNullable<IssuedOfficialForm['placed']> = [];
  const problems: string[] = [];
  for (const x of filled.texts) {
    const text = safe(font, x.text);
    if (!text.trim()) continue;
    const slots: TextGeometry[] = x.spots
      ? x.spots.map((s) => ({
          kind: 'text',
          width: s.width ?? 0,
          height: 0,
          maxLen: null,
          multiline: false,
        }))
      : x.fields.map((name) => {
          const g = fields.get(name);
          if (g?.kind !== 'text') throw new Error(`Il modulo non ha il campo di testo «${name}»`);
          return g;
        });
    let placed: { size: number; parts: string[] } | null = null;
    // Un punto può avere una misura più piccola, per le righe basse di una tabella (D458).
    const most = Math.min(...(x.spots ?? []).map((s) => s.size ?? SIZES[0]!), SIZES[0]!);
    for (const size of SIZES.filter((n) => n <= most)) {
      const parts = fit(text, slots, font, size);
      if (parts) {
        placed = { size, parts };
        break;
      }
    }
    if (!placed) {
      problems.push(
        slots.length > 1
          ? `${x.label}: il testo non entra nelle ${slots.length} righe del modulo, va accorciato`
          : `${x.label}: il testo non entra nel campo del modulo, va accorciato`,
      );
      continue;
    }
    placed.parts.forEach((part, i) => {
      if (!part) return;
      if (x.spots) spotted.push({ spot: x.spots[i]!, text: part, size: placed.size });
      else texts.push({ field: x.fields[i]!, text: part, size: placed.size });
    });
  }
  const marks = filled.marks ?? [];
  return {
    form: {
      file: form.file,
      sha256: form.sha256,
      texts,
      boxes: filled.boxes,
      ...(spotted.length || marks.length ? { placed: spotted, marks } : {}),
      ...(form.pages ? { pages: form.pages } : {}),
    },
    problems,
  };
}

/** La pagina di un'annotazione: quella che dichiara, o quella che la elenca. */
function pageOf(pages: PDFPage[], w: PDFWidgetAnnotation, dict: PDFDict): PDFPage | undefined {
  const ref = w.P();
  return (
    pages.find((p) => ref && p.ref === ref) ??
    pages.find((p) =>
      (p.node.Annots()?.asArray() ?? []).some((a) => p.doc.context.lookup(a) === dict),
    )
  );
}

/** Il riferimento all'aspetto da disegnare: quello del campo, o lo stato scelto di una casella. */
function appearanceRef(doc: PDFDocument, w: PDFWidgetAnnotation, state: string): PDFRef | null {
  const ap = w.dict.lookupMaybe(PDFName.of('AP'), PDFDict);
  if (!ap) return null;
  let normal = ap.get(PDFName.of('N'));
  const resolved = normal instanceof PDFRef ? doc.context.lookup(normal) : normal;
  if (resolved instanceof PDFDict) normal = resolved.get(PDFName.of(state));
  if (normal instanceof PDFRef) return normal;
  if (normal instanceof PDFStream) return doc.context.register(normal);
  return null;
}

/**
 * Il PDF del certificato sul modulo ufficiale (D321). I campi diventano parte della pagina senza
 * cancellare oggetti del file (la struttura del PDF li cita ancora), e il modulo non resta
 * compilabile. Con le date del rilascio, lo stesso certificato dà lo stesso file.
 */
export async function renderOfficialFormPdf(d: {
  form: IssuedOfficialForm;
  title: string;
  createdAt: Date;
  annulled?: { on: string; reason: string } | null;
}): Promise<Uint8Array> {
  const doc = await PDFDocument.load(officialFormBytes(d.form.file, d.form.sha256), {
    updateMetadata: false,
  });
  const form = doc.getForm();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const x of d.form.texts) {
    const field = form.getTextField(x.field);
    field.setFontSize(x.size);
    field.setText(safe(font, x.text));
  }
  form.updateFieldAppearances(font);
  const marked = new Set(d.form.boxes.map((b) => `${b.field}\u0000${b.state}`));
  const pages = doc.getPages();
  for (const field of form.getFields()) {
    const button = field instanceof PDFRadioGroup || field instanceof PDFCheckBox;
    for (const w of field.acroField.getWidgets()) {
      const page = pageOf(pages, w, w.dict);
      if (!page) continue;
      const on = onState(w);
      const state = button && on && marked.has(`${field.getName()}\u0000${on}`) ? on : 'Off';
      const ref = appearanceRef(doc, w, state);
      const flags = w.dict.lookupMaybe(PDFName.of('F'), PDFNumber)?.asNumber() ?? 0;
      if (ref && !(flags & HIDDEN)) {
        const r = w.getRectangle();
        const name = page.node.newXObject('Campo', ref);
        page.pushOperators(
          pushGraphicsState(),
          translate(r.x, r.y),
          drawObject(name),
          popGraphicsState(),
        );
      }
      const annot = (page.node.Annots()?.asArray() ?? []).find(
        (a) => a instanceof PDFRef && doc.context.lookup(a) === w.dict,
      );
      if (annot instanceof PDFRef) page.node.removeAnnot(annot);
    }
  }
  // Un modulo senza campi: i testi nei loro punti e una X centrata nelle caselle (D452).
  for (const x of d.form.placed ?? [])
    pages[x.spot.page - 1]?.drawText(safe(font, x.text), {
      x: x.spot.x,
      y: x.spot.y,
      size: x.size,
      font,
    });
  if (d.form.marks?.length) {
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const half = bold.widthOfTextAtSize('X', MARK_SIZE) / 2;
    const middle = bold.heightAtSize(MARK_SIZE, { descender: false }) / 2;
    for (const s of d.form.marks)
      pages[s.page - 1]?.drawText('X', {
        x: s.x - half,
        y: s.y - middle,
        size: MARK_SIZE,
        font: bold,
      });
  }
  // Le pagine che non si stampano, dall'ultima (D452).
  if (d.form.pages)
    for (let i = pages.length - 1; i >= 0; i -= 1)
      if (!d.form.pages.includes(i + 1)) doc.removePage(i);
  doc.catalog.delete(PDFName.of('AcroForm'));
  // I metadati del file dell'ente non servono al certificato: titolo e date sono del rilascio.
  doc.catalog.delete(PDFName.of('Metadata'));
  doc.setTitle(d.title);
  doc.setAuthor('');
  doc.setSubject('');
  doc.setKeywords([]);
  doc.setProducer('');
  doc.setCreator('');
  doc.setCreationDate(d.createdAt);
  doc.setModificationDate(d.createdAt);
  if (d.annulled) await annulledMarks(doc, d.annulled);
  return doc.save({ updateFieldAppearances: false });
}

/**
 * Il certificato annullato: «ANNULLATO» di traverso su ogni pagina e, in alto sulla prima, la data
 * e il motivo. Il motivo intero resta nella cartella; sul modulo stanno tre righe, nello spazio
 * libero a destra del logo e sopra «Mod. 500 - Medico», lontano dal bordo che la stampante non
 * stampa.
 */
async function annulledMarks(doc: PDFDocument, annulled: { on: string; reason: string }) {
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const red = rgb(0.7, 0, 0);
  for (const page of doc.getPages()) {
    const { width, height } = page.getSize();
    const size = 90;
    const w = bold.widthOfTextAtSize('ANNULLATO', size);
    const angle = Math.atan2(height, width);
    page.drawText('ANNULLATO', {
      x: width / 2 - (Math.cos(angle) * w) / 2,
      y: height / 2 - (Math.sin(angle) * w) / 2,
      size,
      font: bold,
      color: red,
      opacity: 0.2,
      rotate: degrees((angle * 180) / Math.PI),
    });
  }
  const first = doc.getPages()[0]!;
  const { width, height } = first.getSize();
  const size = 8;
  const left = 140;
  const room = width - left - 20;
  const words = safe(bold, `ANNULLATO il ${annulled.on}: ${annulled.reason}`).split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (bold.widthOfTextAtSize(candidate, size) <= room || !current) current = candidate;
    else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  if (lines.length > 3) {
    lines.length = 3;
    let last = lines[2]!;
    while (last && bold.widthOfTextAtSize(`${last} …`, size) > room) last = last.slice(0, -1);
    lines[2] = `${last.trimEnd()} …`;
  }
  lines.forEach((l, i) =>
    first.drawText(l, { x: left, y: height - 20 - i * (size + 2), size, font: bold, color: red }),
  );
}
