/**
 * Lettura dei referti di laboratorio nel browser (D370). Il testo dei PDF si legge con pdf.js; le
 * pagine senza testo e le immagini si riconoscono con Tesseract e il modello italiano, serviti dal
 * nostro dominio (regola 8, `apps/web/ocr/LEGGIMI.md`). Il file non esce dal computer finché chi
 * legge non registra il referto o non lo prepara per il medico; le righe lette sono proposte, che il
 * medico controlla e conferma.
 */
import {
  placedFromOcr,
  placedFromPdf,
  readLabReport,
  SCANNED_PAGE_CHARS,
  type LabReportReading,
  type OcrLine,
  type PlacedText,
} from '@mmg/domain/lab-reading';
import { blocksToText, pageLines, pageLinesToBlocks } from '@mmg/domain/document-lines';
import type { OPS as PdfOps, PDFPageProxy } from 'pdfjs-dist';
import type { Worker as TesseractWorker } from 'tesseract.js';

export type ReportMedia = 'application/pdf' | 'image/jpeg' | 'image/png';
/** Come si è letto: dal testo del PDF, dalle immagini delle pagine, o in parte e in parte. */
export type ReadingMethod = 'testo' | 'scansione' | 'misto';

export interface ReportFileReading extends LabReportReading {
  tipo: ReportMedia;
  metodo: ReadingMethod;
  pagine: number;
}

export const READING_METHOD_LABELS: Record<ReadingMethod, string> = {
  testo: 'dal testo del PDF',
  scansione: 'dalla scansione',
  misto: 'in parte dal testo del PDF, in parte dalla scansione',
};

/** Il tipo del file dal contenuto, non dal nome: PDF, JPEG o PNG. */
export function reportMediaOf(bytes: Uint8Array): ReportMedia | null {
  const starts = (...head: number[]) => head.every((b, i) => bytes[i] === b);
  if (starts(0x25, 0x50, 0x44, 0x46, 0x2d)) return 'application/pdf';
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  return null;
}

/**
 * Dove sono i file del riconoscimento e come arriva il modello. Nell'applicazione stanno accanto
 * alla pagina; la dimostrazione, che serve solo file di testo, manda il modello in base64.
 */
export const ocrSettings = {
  base: (): string => new URL(import.meta.env.BASE_URL, location.href).href,
  modelFile: 'ocr-ita.traineddata',
  decodeModel: async (res: Response): Promise<Uint8Array> =>
    new Uint8Array(await res.arrayBuffer()),
};

/** Un referto ha poche pagine: oltre, il file è probabilmente un'altra cosa. */
export const READ_MAX_PAGES = 20;
/**
 * Le pagine senza testo si disegnano alla risoluzione delle immagini che contengono, perché le
 * misure che il programma di scansione dà alla pagina possono essere qualsiasi; e, se la pagina ha le
 * misure di un foglio, almeno a 300 punti per pollice…
 */
const OCR_DPI = 300;
/** …ma non oltre 16 milioni di punti (un A4 a circa 400 punti per pollice), per memoria e tempo. */
const OCR_MAX_PIXELS = 16_000_000;
/** Oltre il lato lungo dell'A3, in punti tipografici, la pagina non ha le misure di un foglio. */
const PAPER_MAX_POINTS = 1191;
/** Contano le immagini che coprono almeno un quarto della pagina: la scansione, non un logo. */
const SCAN_MIN_AREA = 0.25;
/** Un modulo WebAssembly minimo con le istruzioni SIMD: se è valido, il motore più veloce. */
const SIMD_PROBE = new Uint8Array([
  0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15,
  253, 98, 11,
]);

/** Il motore del riconoscimento, avviato alla prima pagina che ne ha bisogno e fermato alla fine. */
class OcrSession {
  private worker: Promise<TesseractWorker> | null = null;
  private label = '';

  constructor(private readonly onStep: (message: string) => void) {}

  private start(): Promise<TesseractWorker> {
    this.worker ??= (async () => {
      this.onStep('Preparazione del riconoscimento del testo…');
      const { createWorker, OEM } = await import('tesseract.js');
      const base = ocrSettings.base();
      const res = await fetch(new URL(ocrSettings.modelFile, base));
      if (!res.ok)
        throw new Error(`Il modello del riconoscimento del testo non è arrivato (${res.status}).`);
      const data = await ocrSettings.decodeModel(res);
      const simd = WebAssembly.validate(SIMD_PROBE);
      return createWorker([{ code: 'ita', data }], OEM.LSTM_ONLY, {
        workerPath: new URL('ocr-worker.js', base).href,
        corePath: new URL(simd ? 'ocr-core-simd-lstm.wasm.js' : 'ocr-core-lstm.wasm.js', base).href,
        workerBlobURL: false,
        cacheMethod: 'none',
        logger: (m) => {
          if (m.status === 'recognizing text')
            this.onStep(`Riconoscimento del testo ${this.label}: ${Math.round(m.progress * 100)}%`);
        },
      }).catch(() => {
        throw new Error('Il riconoscimento del testo non si avvia in questo browser.');
      });
    })();
    return this.worker;
  }

  async recognize(image: HTMLCanvasElement | Blob, label: string): Promise<OcrLine[]> {
    this.label = label;
    this.onStep(`Riconoscimento del testo ${label}…`);
    const worker = await this.start();
    const { data } = await worker.recognize(image, {}, { blocks: true, text: false });
    return (data.blocks ?? []).flatMap((b) =>
      b.paragraphs.flatMap((p) =>
        p.lines.map((l) => ({
          words: l.words.map((w) => ({ text: w.text, confidence: w.confidence, bbox: w.bbox })),
          baseline: l.baseline,
        })),
      ),
    );
  }

  async stop(): Promise<void> {
    const worker = await this.worker?.catch(() => null);
    await worker?.terminate();
  }
}

type Matrix = [number, number, number, number, number, number];
const times = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

/**
 * La scala, da punti tipografici a punti dell'immagine, a cui la scansione della pagina si disegna
 * punto per punto; 0 se la pagina non ha immagini grandi. Si segue la matrice di trasformazione
 * delle istruzioni della pagina: un'immagine occupa il quadrato unitario dello spazio corrente.
 */
async function scanScale(page: PDFPageProxy, ops: typeof PdfOps, area: number): Promise<number> {
  const { fnArray, argsArray } = await page.getOperatorList();
  let m: Matrix = [1, 0, 0, 1, 0, 0];
  const saved: Matrix[] = [];
  let best = 0;
  fnArray.forEach((fn, i) => {
    const args = argsArray[i] as unknown[];
    if (fn === ops.save) saved.push(m);
    else if (fn === ops.restore) m = saved.pop() ?? m;
    else if (fn === ops.transform) m = times(m, args as Matrix);
    else if (fn === ops.paintFormXObjectBegin) {
      saved.push(m);
      if (Array.isArray(args[0])) m = times(m, args[0] as Matrix);
    } else if (fn === ops.paintFormXObjectEnd) m = saved.pop() ?? m;
    else if (
      fn === ops.paintImageXObject ||
      fn === ops.paintInlineImageXObject ||
      fn === ops.paintImageMaskXObject
    ) {
      const image = args[0] as { width?: number; height?: number } | undefined;
      const [w, h] =
        fn === ops.paintImageXObject
          ? [Number(args[1]), Number(args[2])]
          : [Number(image?.width), Number(image?.height)];
      const dw = Math.hypot(m[0], m[1]);
      const dh = Math.hypot(m[2], m[3]);
      if (w > 0 && h > 0 && dw * dh >= SCAN_MIN_AREA * area)
        best = Math.max(best, Math.min(w / dw, h / dh));
    }
  });
  return best;
}

/** Le righe di una pagina disegnata, riportate ai punti del PDF come le pagine con il testo. */
const toPoints = (items: PlacedText[], scale: number): PlacedText[] =>
  items.map((p) => ({
    ...p,
    x: p.x / scale,
    y: p.y / scale,
    width: p.width / scale,
    height: p.height / scale,
  }));

/**
 * Un file letto con la posizione di ogni pezzo di testo: le pagine con il testo del PDF e quelle
 * riconosciute da una scansione. Se ne ricavano il referto (D370) o la cartella stampata (D386).
 */
export interface PlacedFile {
  tipo: ReportMedia;
  metodo: ReadingMethod;
  pagine: number;
  items: PlacedText[];
  /** Le pagine lette con il riconoscimento del testo. */
  scansionate: number[];
}

/** Fin dove si legge: le pagine del PDF e, fra queste, quelle da riconoscere; i messaggi oltre. */
export interface ReadLimits {
  pages: number;
  scanned: number;
  tooManyPages: (pages: number) => string;
  tooManyScanned: (scanned: number) => string;
}

const REPORT_LIMITS: ReadLimits = {
  pages: READ_MAX_PAGES,
  scanned: READ_MAX_PAGES,
  tooManyPages: (n) =>
    `Il PDF ha ${n} pagine: si leggono referti di ${READ_MAX_PAGES} pagine al più.`,
  tooManyScanned: (n) =>
    `Il PDF ha ${n} pagine scansionate: si leggono referti di ${READ_MAX_PAGES} pagine al più.`,
};

/**
 * Legge un PDF (con il testo, scansionato o in parte e in parte) o un'immagine (JPEG, PNG): prima il
 * testo di tutte le pagine, poi il riconoscimento delle pagine senza testo, se non sono troppe.
 * `onStep` riceve le fasi da mostrare; un file che non si legge dà un errore con il motivo.
 */
export async function readPlacedFile(
  file: Blob,
  onStep: (message: string) => void = () => {},
  limits: ReadLimits = REPORT_LIMITS,
): Promise<PlacedFile> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const tipo = reportMediaOf(bytes);
  if (!tipo) throw new Error('Il file non è un PDF né un’immagine JPEG o PNG.');
  const ocr = new OcrSession(onStep);
  try {
    if (tipo !== 'application/pdf') {
      const lines = await ocr.recognize(file, 'dell’immagine');
      return {
        tipo,
        metodo: 'scansione',
        pagine: 1,
        items: placedFromOcr(1, lines),
        scansionate: [1],
      };
    }
    onStep('Lettura del testo del PDF…');
    const pdfjs = await import('pdfjs-dist');
    const { default: workerSrc } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
    pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
    // pdf.js può prendersi i byte: gliene si dà una copia, perché il file si allega dopo.
    const task = pdfjs.getDocument({ data: bytes.slice() });
    const doc = await task.promise.catch((e: unknown) => {
      throw new Error(
        (e as { name?: string } | null)?.name === 'PasswordException'
          ? 'Il PDF è protetto da password: va aperto e salvato senza, poi si legge.'
          : 'Il PDF è danneggiato e non si legge.',
      );
    });
    try {
      if (doc.numPages > limits.pages) throw new Error(limits.tooManyPages(doc.numPages));
      const byPage: PlacedText[][] = [];
      const scanned: number[] = [];
      for (let n = 1; n <= doc.numPages; n++) {
        if (doc.numPages > READ_MAX_PAGES && n % 20 === 0)
          onStep(`Lettura del testo del PDF: pagina ${n} di ${doc.numPages}…`);
        const page = await doc.getPage(n);
        const viewport = page.getViewport({ scale: 1 });
        const placed = placedFromPdf(n, viewport.height, (await page.getTextContent()).items);
        const chars = placed.reduce((k, p) => k + p.text.replace(/\s/g, '').length, 0);
        if (chars >= SCANNED_PAGE_CHARS) byPage[n] = placed;
        else scanned.push(n);
        page.cleanup();
      }
      if (scanned.length > limits.scanned) throw new Error(limits.tooManyScanned(scanned.length));
      // Una pagina senza testo è una scansione: si disegna come un'immagine e si riconosce.
      for (const n of scanned) {
        const page = await doc.getPage(n);
        const viewport = page.getViewport({ scale: 1 });
        const area = viewport.width * viewport.height;
        const paper = Math.max(viewport.width, viewport.height) <= PAPER_MAX_POINTS;
        const native = await scanScale(page, pdfjs.OPS, area);
        let scale = Math.max(native, paper || native === 0 ? OCR_DPI / 72 : 0);
        const pixels = area * scale * scale;
        if (pixels > OCR_MAX_PIXELS) scale *= Math.sqrt(OCR_MAX_PIXELS / pixels);
        const drawn = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(drawn.width);
        canvas.height = Math.ceil(drawn.height);
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Il browser non riesce a disegnare la pagina del PDF.');
        context.fillStyle = '#fff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, canvasContext: context, viewport: drawn }).promise;
        const lines = await ocr.recognize(canvas, `della pagina ${n} di ${doc.numPages}`);
        byPage[n] = toPoints(placedFromOcr(n, lines), scale);
        canvas.width = canvas.height = 0;
        page.cleanup();
      }
      const metodo: ReadingMethod =
        scanned.length === 0 ? 'testo' : scanned.length === doc.numPages ? 'scansione' : 'misto';
      return {
        tipo,
        metodo,
        pagine: doc.numPages,
        items: byPage.flatMap((p) => p ?? []),
        scansionate: scanned,
      };
    } finally {
      await task.destroy();
    }
  } finally {
    await ocr.stop();
  }
}

/** Il referto di laboratorio letto da un file (D370). */
export function reportOf(p: PlacedFile): ReportFileReading {
  return { ...readLabReport(p.items), tipo: p.tipo, metodo: p.metodo, pagine: p.pagine };
}

/** Legge un referto in PDF (con il testo, scansionato o in parte e in parte) o in immagine. */
export async function readReportFile(
  file: Blob,
  onStep: (message: string) => void = () => {},
): Promise<ReportFileReading> {
  return reportOf(await readPlacedFile(file, onStep));
}

/**
 * Il testo di una cartella stampata letta in parte o tutta dalla scansione (D386), nella forma che
 * il lettore dei documenti di testo del servizio riconosce: le righe ricomposte con le stesse regole
 * del servizio; i titoli, senza la grandezza del carattere, si riconoscono poi dal testo.
 */
export function recordText(p: PlacedFile): string {
  const scanned = new Set(p.scansionate);
  const lines = [
    ...pageLines(
      p.items.filter((i) => !scanned.has(i.page)),
      { spaces: 'gap', size: 'max' },
    ),
    ...pageLines(
      p.items.filter((i) => scanned.has(i.page)),
      { spaces: 'always', size: 'median' },
    ),
  ].sort((a, b) => a.page - b.page || a.y - b.y);
  return blocksToText(pageLinesToBlocks(lines, { headings: false }));
}

/** Il file in base64, come lo vuole il servizio per gli allegati. */
export function fileBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = typeof reader.result === 'string' ? reader.result : '';
      resolve(url.slice(url.indexOf(',') + 1));
    };
    reader.onerror = () => reject(new Error('Il file non si legge.'));
    reader.readAsDataURL(file);
  });
}
