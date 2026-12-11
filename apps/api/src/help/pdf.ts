import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { COMPANY_BRAND, PRODUCT_NAME } from '@mmg/brand';
import { HELP_CHAPTERS, HELP_MENUS, HELP_SCREENSHOTS, PROGRAM_VERSION } from '@mmg/domain';
import {
  concatTransformationMatrix,
  drawObject,
  PDFDocument,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  StandardFonts,
  type PDFFont,
  type PDFPage,
} from 'pdf-lib';

/**
 * Le istruzioni del programma in PDF (D465), dagli stessi testi del menu «Aiuto», con le schermate
 * che le prove nel browser fanno con i pazienti inventati (docs/schermate, rifatte con
 * `test/e2e/schermate.ts`). Una schermata che manca si salta: il testo basta da solo.
 */
export const SCREENSHOTS_DIR = join(
  import.meta.dirname,
  '..',
  '..',
  '..',
  '..',
  'docs',
  'schermate',
);

/** Il file di una schermata, solo se un capitolo la cita: nessun altro file esce di qui. */
export function helpScreenshot(file: string, dir = SCREENSHOTS_DIR): Buffer | undefined {
  if (!HELP_SCREENSHOTS.has(file)) return undefined;
  const p = join(dir, file);
  return existsSync(p) ? readFileSync(p) : undefined;
}

const A4: [number, number] = [595.28, 841.89];
const MARGIN = 56;
const WIDTH = A4[0] - 2 * MARGIN;
const BLUE = rgb(0x1b / 255, 0x23 / 255, 0x7a / 255);
const TEXT = rgb(0x0e / 255, 0x14 / 255, 0x35 / 255);
const GREY = rgb(0.35, 0.37, 0.45);

function safe(font: PDFFont, text: string): string {
  const set = new Set(font.getCharacterSet());
  return [...text].map((c) => (set.has(c.codePointAt(0)!) ? c : '?')).join('');
}

function wrap(font: PDFFont, text: string, size: number, width: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of safe(font, text).split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= width || !line) line = next;
    else {
      out.push(line);
      line = word;
    }
  }
  if (line) out.push(line);
  return out;
}

class Writer {
  page!: PDFPage;
  y = 0;
  pages = 0;
  constructor(
    readonly doc: PDFDocument,
    readonly regular: PDFFont,
    readonly bold: PDFFont,
    readonly italic: PDFFont,
  ) {
    this.newPage();
  }

  newPage() {
    this.page = this.doc.addPage(A4);
    this.pages++;
    this.y = A4[1] - MARGIN;
    const foot = safe(
      this.regular,
      `Istruzioni di ${PRODUCT_NAME} ${PROGRAM_VERSION} – pagina ${this.pages}`,
    );
    this.page.drawText(foot, {
      x: MARGIN,
      y: MARGIN / 2,
      size: 8,
      font: this.regular,
      color: GREY,
    });
  }

  room(h: number) {
    if (this.y - h < MARGIN) this.newPage();
  }

  text(
    t: string,
    o: { size?: number; font?: PDFFont; color?: typeof TEXT; indent?: number; gap?: number } = {},
  ) {
    const size = o.size ?? 10.5;
    const font = o.font ?? this.regular;
    const indent = o.indent ?? 0;
    const lead = size * 1.35;
    for (const l of wrap(font, t, size, WIDTH - indent)) {
      this.room(lead);
      this.y -= lead;
      this.page.drawText(l, { x: MARGIN + indent, y: this.y, size, font, color: o.color ?? TEXT });
    }
    this.y -= o.gap ?? 4;
  }

  /** Un passo numerato: il numero a sinistra, il testo rientrato. */
  step(n: number, t: string) {
    const size = 10.5;
    const lead = size * 1.35;
    wrap(this.regular, t, size, WIDTH - 18).forEach((l, i) => {
      this.room(lead);
      this.y -= lead;
      if (i === 0)
        this.page.drawText(`${n}.`, {
          x: MARGIN + 2,
          y: this.y,
          size,
          font: this.bold,
          color: BLUE,
        });
      this.page.drawText(l, { x: MARGIN + 18, y: this.y, size, font: this.regular, color: TEXT });
    });
    this.y -= 3;
  }

  async image(bytes: Buffer, caption: string) {
    const png = rgbPng(bytes);
    const other = png ? undefined : await this.doc.embedPng(bytes);
    const size = png ?? other!;
    const scale = Math.min(WIDTH / size.width, 330 / size.height);
    const w = size.width * scale;
    const h = size.height * scale;
    this.room(h + 24);
    this.y -= h;
    if (png) {
      // I dati compressi del PNG vanno nel PDF così come sono: il PDF li legge con il predittore
      // PNG. Niente decodifica e ricompressione, che per 40 schermate prendeva 15 secondi.
      const ref = this.doc.context.register(
        this.doc.context.stream(png.idat, {
          Type: 'XObject',
          Subtype: 'Image',
          Width: png.width,
          Height: png.height,
          ColorSpace: 'DeviceRGB',
          BitsPerComponent: 8,
          Filter: 'FlateDecode',
          DecodeParms: { Predictor: 15, Colors: 3, BitsPerComponent: 8, Columns: png.width },
        }),
      );
      const name = this.page.node.newXObject('Schermata', ref);
      this.page.pushOperators(
        pushGraphicsState(),
        concatTransformationMatrix(w, 0, 0, h, MARGIN, this.y),
        drawObject(name),
        popGraphicsState(),
      );
    } else if (other) this.page.drawImage(other, { x: MARGIN, y: this.y, width: w, height: h });
    this.page.drawRectangle({
      x: MARGIN,
      y: this.y,
      width: w,
      height: h,
      borderColor: GREY,
      borderWidth: 0.5,
    });
    this.y -= 4;
    this.text(caption, { size: 9, font: this.italic, color: GREY, gap: 10 });
  }
}

/**
 * Un PNG RGB a 8 bit senza interlacciamento (come le schermate delle prove nel browser): misure e
 * dati compressi. Gli altri PNG passano da `embedPng`.
 */
export function rgbPng(b: Buffer): { width: number; height: number; idat: Buffer } | undefined {
  if (b.length < 33 || b.readUInt32BE(0) !== 0x89504e47 || b.readUInt32BE(4) !== 0x0d0a1a0a)
    return undefined;
  let off = 8;
  let header: Buffer | undefined;
  const idat: Buffer[] = [];
  while (off + 12 <= b.length) {
    const len = b.readUInt32BE(off);
    const type = b.toString('latin1', off + 4, off + 8);
    const data = b.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') header = data;
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  if (!header || header[8] !== 8 || header[9] !== 2 || header[12] !== 0 || !idat.length)
    return undefined;
  return {
    width: header.readUInt32BE(0),
    height: header.readUInt32BE(4),
    idat: Buffer.concat(idat),
  };
}

/**
 * Il PDF intero. `screenshotsDir: null` lo fa senza schermate (più leggero, per le prove).
 */
export async function helpPdf(
  opts: { screenshotsDir?: string | null; date?: Date } = {},
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const title = `Istruzioni di ${PRODUCT_NAME}`;
  doc.setTitle(title);
  doc.setAuthor(COMPANY_BRAND);
  doc.setLanguage('it-IT');
  const w = new Writer(
    doc,
    await doc.embedFont(StandardFonts.Helvetica),
    await doc.embedFont(StandardFonts.HelveticaBold),
    await doc.embedFont(StandardFonts.HelveticaOblique),
  );

  // Frontespizio e indice, nell'ordine dei menu.
  w.y -= 120;
  w.text(PRODUCT_NAME, { size: 30, font: w.bold, color: BLUE, gap: 2 });
  w.text(`by ${COMPANY_BRAND}`, { size: 11, color: GREY, gap: 24 });
  w.text('Istruzioni del programma', { size: 18, font: w.bold, gap: 6 });
  const day = (opts.date ?? new Date()).toLocaleDateString('it-IT', { timeZone: 'Europe/Rome' });
  w.text(
    `Versione ${PROGRAM_VERSION}, ${day}. Gli stessi testi sono nel menu «Aiuto» del programma, dove le visite guidate mostrano i passi sulle pagine vere. Le schermate sono fatte con pazienti inventati.`,
    {
      color: GREY,
      gap: 28,
    },
  );
  w.text('Indice', { size: 14, font: w.bold, color: BLUE, gap: 6 });
  for (const menu of HELP_MENUS) {
    const chapters = HELP_CHAPTERS.filter((c) => c.menu === menu);
    if (!chapters.length) continue;
    w.text(menu, { font: w.bold, gap: 1 });
    for (const c of chapters) w.text(c.title, { indent: 14, gap: 1 });
    w.y -= 4;
  }

  for (const c of HELP_CHAPTERS) {
    w.newPage();
    w.text(c.menu, { size: 9, color: GREY, gap: 2 });
    w.text(c.title, { size: 17, font: w.bold, color: BLUE, gap: 8 });
    w.text(c.summary, { gap: 10 });
    for (const t of c.tasks) {
      w.room(40);
      w.text(t.title, { size: 12, font: w.bold, gap: 3 });
      t.steps.forEach((s, i) => w.step(i + 1, s));
      w.y -= 6;
    }
    if (opts.screenshotsDir === null) continue;
    for (const s of c.screenshots ?? []) {
      const bytes = helpScreenshot(s.file, opts.screenshotsDir);
      if (bytes) await w.image(bytes, s.caption);
    }
  }
  return doc.save();
}

/** Il PDF con le schermate si fa una volta per versione: i testi e le schermate non cambiano. */
let cached: Promise<Uint8Array> | undefined;
export function cachedHelpPdf(): Promise<Uint8Array> {
  cached ??= helpPdf().catch((e: unknown) => {
    cached = undefined;
    throw e;
  });
  return cached;
}
