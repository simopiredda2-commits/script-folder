import { type DocBlock, pageLines, pageLinesToBlocks } from '@mmg/domain/document-lines';
import type { PlacedText } from '@mmg/domain/lab-reading';
import { decodeText } from '@mmg/reference';
import { documentRecords, documentTables, type NamedDocument, textBlocks } from './document';
import { MAX_UNCOMPRESSED_BYTES } from './limits';
import { type Deadline, FileRejected, type ReadFile } from './table';
import { scanXml, xmlText, type XmlWords } from './xml';
import { ARCHIVE_ZIP_WORDS, listZip, readZipEntries, type ZipEntry, type ZipWords } from './zip';

/**
 * I formati dei documenti a sezioni (D379, D386): HTML, testo, Word (DOCX), OpenDocument (ODT),
 * PDF con il testo, e uno ZIP di questi, un documento per paziente. Ognuno diventa una sequenza di
 * titoli e righe (`DocBlock`); il resto lo fa `document.ts`. Si legge solo il testo: niente script,
 * immagini, collegamenti, campi nascosti o macro; i tetti sono quelli di `limits.ts`.
 */

/* HTML ---------------------------------------------------------------------------------------------- */

const ENTITIES: Record<string, string> = {
  nbsp: '\u00a0',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  iexcl: '¡',
  cent: '¢',
  pound: '£',
  curren: '¤',
  yen: '¥',
  brvbar: '¦',
  sect: '§',
  uml: '¨',
  copy: '©',
  ordf: 'ª',
  laquo: '«',
  not: '¬',
  shy: '',
  reg: '®',
  macr: '¯',
  deg: '°',
  plusmn: '±',
  sup2: '²',
  sup3: '³',
  acute: '´',
  micro: 'µ',
  para: '¶',
  middot: '·',
  cedil: '¸',
  sup1: '¹',
  ordm: 'º',
  raquo: '»',
  frac14: '¼',
  frac12: '½',
  frac34: '¾',
  iquest: '¿',
  times: '×',
  divide: '÷',
  Agrave: 'À',
  Aacute: 'Á',
  Acirc: 'Â',
  Atilde: 'Ã',
  Auml: 'Ä',
  Aring: 'Å',
  AElig: 'Æ',
  Ccedil: 'Ç',
  Egrave: 'È',
  Eacute: 'É',
  Ecirc: 'Ê',
  Euml: 'Ë',
  Igrave: 'Ì',
  Iacute: 'Í',
  Icirc: 'Î',
  Iuml: 'Ï',
  ETH: 'Ð',
  Ntilde: 'Ñ',
  Ograve: 'Ò',
  Oacute: 'Ó',
  Ocirc: 'Ô',
  Otilde: 'Õ',
  Ouml: 'Ö',
  Oslash: 'Ø',
  Ugrave: 'Ù',
  Uacute: 'Ú',
  Ucirc: 'Û',
  Uuml: 'Ü',
  Yacute: 'Ý',
  THORN: 'Þ',
  szlig: 'ß',
  agrave: 'à',
  aacute: 'á',
  acirc: 'â',
  atilde: 'ã',
  auml: 'ä',
  aring: 'å',
  aelig: 'æ',
  ccedil: 'ç',
  egrave: 'è',
  eacute: 'é',
  ecirc: 'ê',
  euml: 'ë',
  igrave: 'ì',
  iacute: 'í',
  icirc: 'î',
  iuml: 'ï',
  eth: 'ð',
  ntilde: 'ñ',
  ograve: 'ò',
  oacute: 'ó',
  ocirc: 'ô',
  otilde: 'õ',
  ouml: 'ö',
  oslash: 'ø',
  ugrave: 'ù',
  uacute: 'ú',
  ucirc: 'û',
  uuml: 'ü',
  yacute: 'ý',
  thorn: 'þ',
  yuml: 'ÿ',
  euro: '€',
  ndash: '–',
  mdash: '—',
  lsquo: '‘',
  rsquo: '’',
  sbquo: '‚',
  ldquo: '“',
  rdquo: '”',
  bdquo: '„',
  bull: '•',
  hellip: '…',
  prime: '′',
  trade: '™',
  le: '≤',
  ge: '≥',
  ne: '≠',
  asymp: '≈',
  minus: '−',
  larr: '←',
  rarr: '→',
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  mu: 'μ',
  ensp: ' ',
  emsp: ' ',
  thinsp: ' ',
  zwnj: '',
  zwj: '',
  lrm: '',
  rlm: '',
};

/** Le entità di un testo HTML; una sconosciuta resta com'è. */
export function decodeHtmlEntities(s: string): string {
  if (!s.includes('&')) return s;
  return s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z][a-z0-9]{1,31});?/gi, (all, e: string) => {
    if (e[0] === '#') {
      const code =
        e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
        ? String.fromCodePoint(code)
        : '';
    }
    return ENTITIES[e] ?? all;
  });
}

/** Il testo di una pagina HTML: la codifica dichiarata nella pagina, altrimenti riconosciuta. */
function htmlText(bytes: Uint8Array): string {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 4096)).toLowerCase();
  const declared = /<meta[^>]+charset\s*=\s*["']?\s*([a-z0-9_-]+)/.exec(head)?.[1];
  if (declared && /^(iso-?8859-1|latin-?1|windows-1252|cp1252|us-ascii)$/.test(declared))
    return new TextDecoder('windows-1252').decode(bytes);
  if (declared === 'utf-8' || declared === 'utf8') {
    try {
      const t = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      return t.charCodeAt(0) === 0xfeff ? t.slice(1) : t;
    } catch {
      // Dichiarata UTF-8 ma non lo è: si riconosce come per i CSV.
    }
  }
  return decodeText(bytes).text;
}

const BLOCK_TAGS = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'caption',
  'center',
  'dd',
  'div',
  'dl',
  'dt',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hr',
  'li',
  'main',
  'nav',
  'ol',
  'p',
  'pre',
  'section',
  'table',
  'tbody',
  'td',
  'tfoot',
  'th',
  'thead',
  'tr',
  'ul',
  'body',
  'html',
]);
const SKIPPED = new Set([
  'script',
  'style',
  'head',
  'title',
  'noscript',
  'template',
  'svg',
  'math',
  'object',
  'iframe',
  'select',
  'textarea',
  'button',
]);
const VOID = new Set([
  'br',
  'hr',
  'img',
  'meta',
  'link',
  'input',
  'wbr',
  'col',
  'area',
  'base',
  'source',
]);
const INDENT_STYLE = /(?:margin-left|padding-left|text-indent|margin-inline-start)\s*:\s*([\d.]+)/i;

/**
 * Una pagina HTML come testo: titoli `h1`–`h6`, paragrafi e righe, voci di elenco, celle di una
 * riga di tabella unite con « - », il rientro da stile, elenchi annidati o spazi iniziali. Un
 * paragrafo tutto in grassetto e breve è un titolo, sotto gli `h6`. Script, stili, moduli e
 * oggetti si saltano.
 */
export function htmlBlocks(bytes: Uint8Array, deadline: Deadline): DocBlock[] {
  const html = htmlText(bytes);
  const out: DocBlock[] = [];
  let text = '';
  let bold = 0;
  let boldChars = 0;
  let heading = 0;
  let item = false;
  let indent = 0;
  let listDepth = 0;
  let quoteDepth = 0;
  let boldDepth = 0;
  let cellOpen = false;
  const flush = () => {
    const raw = text;
    text = '';
    const lead = /^[\s\u00a0]*/.exec(raw)![0].replace(/[^\u00a0]/g, '').length;
    const t = raw.replace(/[\s\u00a0]+/g, ' ').trim();
    const allBold = bold > 0 && boldChars >= t.replace(/\s/g, '').length;
    bold = 0;
    boldChars = 0;
    if (!t) return;
    if (heading) out.push({ kind: 'heading', level: heading, text: t });
    else if (allBold && !item && t.length <= 80 && !/:\s*\S/.test(t))
      out.push({ kind: 'heading', level: 7, text: t });
    else
      out.push({
        kind: 'line',
        text: t,
        indent: indent > 0 || quoteDepth > 0 || lead >= 2 || (item && listDepth > 1) ? 1 : 0,
        item,
      });
  };
  const n = html.length;
  let i = 0;
  while (i < n) {
    deadline.check();
    const lt = html.indexOf('<', i);
    const chunk = html.slice(i, lt < 0 ? n : lt);
    if (chunk) {
      const t = decodeHtmlEntities(chunk);
      text += t;
      if (boldDepth > 0) {
        bold++;
        boldChars += t.replace(/[\s\u00a0]/g, '').length;
      }
    }
    if (lt < 0) break;
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      i = end < 0 ? n : end + 3;
      continue;
    }
    const m = /^<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/.exec(
      html.slice(lt, lt + 4096),
    );
    if (!m) {
      // «<» o «<!DOCTYPE …>»: il primo è testo, il secondo si salta.
      if (html[lt + 1] === '!' || html[lt + 1] === '?') {
        const end = html.indexOf('>', lt);
        i = end < 0 ? n : end + 1;
      } else {
        text += '<';
        i = lt + 1;
      }
      continue;
    }
    i = lt + m[0].length;
    const closing = m[1] === '/';
    const tag = m[2]!.toLowerCase();
    if (!closing && SKIPPED.has(tag)) {
      const close = new RegExp(`</${tag}\\s*>`, 'gi');
      close.lastIndex = i;
      const end = close.exec(html);
      i = end ? end.index + end[0].length : n;
      continue;
    }
    if (tag === 'b' || tag === 'strong') {
      boldDepth = Math.max(0, boldDepth + (closing ? -1 : 1));
      continue;
    }
    if (tag === 'br') {
      flush();
      continue;
    }
    if (!BLOCK_TAGS.has(tag)) continue;
    if (tag === 'td' || tag === 'th') {
      if (!closing && cellOpen && text.trim()) text += ' - ';
      cellOpen = true;
      continue;
    }
    flush();
    if (tag === 'tr' || tag === 'table') cellOpen = false;
    if (tag === 'ul' || tag === 'ol') listDepth = Math.max(0, listDepth + (closing ? -1 : 1));
    else if (tag === 'blockquote') quoteDepth = Math.max(0, quoteDepth + (closing ? -1 : 1));
    if (closing) {
      if (/^h[1-6]$/.test(tag)) heading = 0;
      if (tag === 'li') item = false;
      indent = 0;
      continue;
    }
    if (VOID.has(tag)) continue;
    heading = /^h[1-6]$/.test(tag) ? Number(tag[1]) : 0;
    if (tag === 'li') item = true;
    const style = /\bstyle\s*=\s*("[^"]*"|'[^']*')/i.exec(m[3] ?? '')?.[1] ?? '';
    const ind = INDENT_STYLE.exec(style);
    indent = ind && Number(ind[1]) > 0 ? 1 : 0;
  }
  flush();
  return out;
}

/** È una pagina HTML? Un elemento della pagina nei primi caratteri, non un XML qualsiasi. */
export function isHtml(bytes: Uint8Array): boolean {
  const head = new TextDecoder('latin1')
    .decode(bytes.subarray(0, 2048))
    .replace(/^\ufeff|^\u00ef\u00bb\u00bf/, '')
    .trimStart()
    .toLowerCase();
  return /^(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*<(?:!doctype\s+html|html[\s>]|head[\s>]|body[\s>]|meta[\s>]|title[\s>]|h[1-6][\s>]|p[\s>]|div[\s>]|table[\s>])/.test(
    head,
  );
}

/* Word e OpenDocument ---------------------------------------------------------------------------- */

const WORD_WORDS: XmlWords = {
  bad: 'Il documento Word è danneggiato',
  doctype: 'Il documento Word contiene una dichiarazione DOCTYPE: non si importa',
  encoding: 'Il documento Word contiene un XML non valido',
  tooComplex: 'Il documento Word è troppo articolato per l’importazione',
};
const ODT_WORDS: XmlWords = {
  bad: 'Il documento ODT è danneggiato',
  doctype: 'Il documento ODT contiene una dichiarazione DOCTYPE: non si importa',
  encoding: 'Il documento ODT contiene un XML non valido',
  tooComplex: 'Il documento ODT è troppo articolato per l’importazione',
};
const WORD_ZIP: ZipWords = {
  bad: 'Il documento è danneggiato',
  tooBig: (mb) => `Il documento, decompresso, supera ${mb} MB: dividilo in documenti più piccoli.`,
};

/** Livello di titolo dagli stili di Word: «Title» è 1, «heading N» è N+1 (anche gli ID tradotti). */
function wordHeadingStyles(styles: string | undefined, deadline: Deadline): Map<string, number> {
  const out = new Map<string, number>();
  if (!styles) return out;
  let id: string | null = null;
  scanXml(
    styles,
    {
      start(name, attrs) {
        if (name === 'style') id = attrs.styleId ?? null;
        else if (id && name === 'name') {
          const v = (attrs.val ?? '').toLowerCase();
          const h = /^heading\s*(\d)$/.exec(v);
          if (h) out.set(id, Number(h[1]) + 1);
          else if (v === 'title') out.set(id, 1);
        } else if (id && name === 'outlineLvl' && !out.has(id))
          out.set(id, Number(attrs.val ?? 9) + 2);
      },
      end(name) {
        if (name === 'style') id = null;
      },
    },
    deadline,
    WORD_WORDS,
  );
  return out;
}

const styleLevel = (styleId: string, styles: Map<string, number>) => {
  const known = styles.get(styleId);
  if (known) return known;
  const m = /^(?:heading|titolo|berschrift|titre)\s*(\d)$/i.exec(styleId);
  if (m) return Number(m[1]) + 1;
  return /^(?:title|titolo)$/i.test(styleId) ? 1 : 0;
};

/**
 * Un documento Word (DOCX): i paragrafi con lo stile di titolo sono titoli, quelli numerati o
 * puntati voci di elenco, il rientro dal paragrafo; le righe di una tabella con le celle unite da
 * « - ». Il testo cancellato con le revisioni e i codici dei campi non si leggono.
 */
function docxBlocks(parts: Map<string, Uint8Array>, deadline: Deadline): DocBlock[] {
  const styles = wordHeadingStyles(
    parts.has('word/styles.xml') ? xmlText(parts.get('word/styles.xml')!, WORD_WORDS) : undefined,
    deadline,
  );
  const xml = xmlText(parts.get('word/document.xml')!, WORD_WORDS);
  const out: DocBlock[] = [];
  let inPPr = 0;
  let inT = false;
  let skip = 0;
  let tableDepth = 0;
  let para = { text: '', level: 0, item: false, indent: 0 };
  let cells: string[] = [];
  let cell = '';
  const emit = (text: string) => {
    for (const piece of text.split('\n')) {
      const t = piece.replace(/\s+/g, ' ').trim();
      if (!t) continue;
      if (para.level) out.push({ kind: 'heading', level: para.level, text: t });
      else out.push({ kind: 'line', text: t, indent: para.indent, item: para.item });
    }
  };
  scanXml(
    xml,
    {
      start(name, attrs, selfClosing) {
        if (skip) {
          if (!selfClosing) skip++;
          return;
        }
        switch (name) {
          case 'delText':
          case 'instrText':
          case 'del':
          case 'footnoteReference':
            if (!selfClosing) skip = 1;
            return;
          case 'p':
            para = { text: '', level: 0, item: false, indent: 0 };
            return;
          case 'pPr':
            if (!selfClosing) inPPr++;
            return;
          case 'pStyle':
            if (inPPr) para.level = styleLevel(attrs.val ?? '', styles);
            return;
          case 'outlineLvl':
            if (inPPr && !para.level) para.level = Number(attrs.val ?? 9) + 2;
            return;
          case 'numPr':
            if (inPPr) para.item = true;
            return;
          case 'ind': {
            const left = Number(attrs.left ?? attrs.start ?? 0);
            if (inPPr && left > 0) para.indent = 1;
            return;
          }
          case 't':
            inT = !selfClosing;
            return;
          case 'tab':
            if (!inPPr) para.text += ' ';
            return;
          case 'br':
          case 'cr':
            if (!inPPr && attrs.type !== 'page') para.text += '\n';
            return;
          case 'noBreakHyphen':
            para.text += '-';
            return;
          case 'tbl':
            tableDepth++;
            return;
          case 'tr':
            if (tableDepth === 1) cells = [];
            return;
          case 'tc':
            if (tableDepth === 1) cell = '';
            return;
        }
      },
      end(name) {
        if (skip) {
          skip--;
          return;
        }
        switch (name) {
          case 'pPr':
            inPPr = Math.max(0, inPPr - 1);
            return;
          case 't':
            inT = false;
            return;
          case 'p':
            if (tableDepth > 0) cell += (cell ? ' ' : '') + para.text.replace(/\n/g, ' ');
            else emit(para.text);
            return;
          case 'tc':
            if (tableDepth === 1) cells.push(cell.trim());
            return;
          case 'tr':
            if (tableDepth === 1) {
              para = { text: cells.filter(Boolean).join(' - '), level: 0, item: false, indent: 0 };
              emit(para.text);
            }
            return;
          case 'tbl':
            tableDepth = Math.max(0, tableDepth - 1);
            return;
        }
      },
      text(t) {
        if (!skip && inT) para.text += t;
      },
    },
    deadline,
    WORD_WORDS,
  );
  return out;
}

/**
 * Un documento OpenDocument (ODT): `text:h` con il livello è un titolo, `text:p` una riga, le voci
 * di `text:list` sono voci di elenco (rientrate se annidate), le righe di tabella come in Word. Le
 * note a piè di pagina e i commenti non si leggono.
 */
function odtBlocks(parts: Map<string, Uint8Array>, deadline: Deadline): DocBlock[] {
  const xml = xmlText(parts.get('content.xml')!, ODT_WORDS);
  const out: DocBlock[] = [];
  let inBody = false;
  let skip = 0;
  let depth = 0; // paragrafi aperti (un paragrafo può contenerne altri in una nota)
  let listDepth = 0;
  let tableDepth = 0;
  let para = { text: '', level: 0, item: false, indent: 0 };
  let cells: string[] = [];
  let cell = '';
  const emit = () => {
    for (const piece of para.text.split('\n')) {
      const t = piece.replace(/\s+/g, ' ').trim();
      if (!t) continue;
      if (para.level) out.push({ kind: 'heading', level: para.level, text: t });
      else out.push({ kind: 'line', text: t, indent: para.indent, item: para.item });
    }
  };
  scanXml(
    xml,
    {
      start(name, attrs, selfClosing) {
        if (name === 'body') inBody = true;
        if (!inBody) return;
        if (skip) {
          if (!selfClosing) skip++;
          return;
        }
        switch (name) {
          case 'note':
          case 'annotation':
          case 'tracked-changes':
          case 'deletion':
            if (!selfClosing) skip = 1;
            return;
          case 'list':
            listDepth++;
            return;
          case 'table':
            tableDepth++;
            return;
          case 'table-row':
            if (tableDepth === 1) cells = [];
            return;
          case 'table-cell':
            if (tableDepth === 1) cell = '';
            return;
          case 'h':
          case 'p':
            if (depth++ === 0)
              para = {
                text: '',
                level: name === 'h' ? Number(attrs['outline-level'] ?? 1) || 1 : 0,
                item: listDepth > 0 && name === 'p',
                indent: listDepth > 1 ? 1 : 0,
              };
            return;
          case 's':
            para.text += ' '.repeat(Math.min(Number(attrs.c ?? 1) || 1, 100));
            return;
          case 'tab':
            para.text += ' ';
            return;
          case 'line-break':
            para.text += '\n';
            return;
        }
      },
      end(name) {
        if (!inBody) return;
        if (skip) {
          skip--;
          return;
        }
        switch (name) {
          case 'list':
            listDepth = Math.max(0, listDepth - 1);
            return;
          case 'h':
          case 'p':
            if (--depth === 0) {
              if (tableDepth > 0) cell += (cell ? ' ' : '') + para.text.replace(/\n/g, ' ');
              else emit();
            }
            depth = Math.max(0, depth);
            return;
          case 'table-cell':
            if (tableDepth === 1) cells.push(cell.trim());
            return;
          case 'table-row':
            if (tableDepth === 1) {
              para = { text: cells.filter(Boolean).join(' - '), level: 0, item: false, indent: 0 };
              emit();
            }
            return;
          case 'table':
            tableDepth = Math.max(0, tableDepth - 1);
            return;
          case 'body':
            inBody = false;
            return;
        }
      },
      text(t) {
        if (inBody && !skip && depth > 0) para.text += t;
      },
    },
    deadline,
    ODT_WORDS,
  );
  return out;
}

/** Che documento c'è in uno ZIP: Word, OpenDocument di testo, o nessuno dei due. */
export function officeKind(entries: ZipEntry[]): 'docx' | 'odt' | null {
  const names = new Set(entries.map((e) => e.name));
  if (names.has('word/document.xml')) return 'docx';
  if (names.has('content.xml') && names.has('mimetype')) return 'odt';
  return null;
}

function officeBlocks(bytes: Uint8Array, entries: ZipEntry[], deadline: Deadline): DocBlock[] {
  const kind = officeKind(entries);
  if (kind === 'docx') {
    const parts = readZipEntries(
      bytes,
      entries,
      (n) => n === 'word/document.xml' || n === 'word/styles.xml',
      deadline,
      WORD_ZIP,
    );
    return docxBlocks(parts, deadline);
  }
  const parts = readZipEntries(
    bytes,
    entries,
    (n) => n === 'content.xml' || n === 'mimetype',
    deadline,
    WORD_ZIP,
  );
  const mime = new TextDecoder().decode(parts.get('mimetype') ?? new Uint8Array()).trim();
  if (mime !== 'application/vnd.oasis.opendocument.text')
    throw new FileRejected(
      mime === 'application/vnd.oasis.opendocument.spreadsheet'
        ? 'È un foglio di calcolo ODS: salvalo come XLSX o CSV e caricalo di nuovo.'
        : 'È un documento OpenDocument che non è un testo: salvalo come ODT, DOCX, PDF o HTML.',
    );
  return odtBlocks(parts, deadline);
}

/* PDF ----------------------------------------------------------------------------------------------- */

/** Pagine di un PDF: un documento più lungo va diviso. */
export const MAX_PDF_PAGES = 500;

/** Aspetta una promessa della libreria entro il tempo della lettura. */
async function withinDeadline<T>(p: Promise<T>, deadline: Deadline): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      p,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new FileRejected(
                'La lettura del file ha superato il tempo massimo: dividilo in file più piccoli.',
              ),
            ),
          deadline.remaining(),
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** I pezzi di testo di un PDF con la loro posizione (pdf.js, come per i referti, D370). */
export async function pdfItems(bytes: Uint8Array, deadline: Deadline): Promise<PlacedText[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  // Il lavoro di pdf.js nello stesso processo, senza aprire un worker: così anche nella
  // dimostrazione, dove il servizio gira già dentro un worker del browser (D221, D386).
  const g = globalThis as { pdfjsWorker?: unknown };
  g.pdfjsWorker ??= await import('pdfjs-dist/legacy/build/pdf.worker.mjs');
  const task = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    enableXfa: false,
    useWorkerFetch: false,
    useSystemFonts: false,
    disableFontFace: true,
    stopAtErrors: false,
    verbosity: 0,
  });
  try {
    const doc = await withinDeadline(task.promise, deadline).catch((err: unknown) => {
      if (err instanceof FileRejected) throw err;
      const name = (err as { name?: string } | null)?.name;
      throw new FileRejected(
        name === 'PasswordException'
          ? 'Il PDF è protetto da una password: salvalo senza password e caricalo di nuovo.'
          : 'Il PDF è danneggiato o non si legge.',
      );
    });
    if (doc.numPages > MAX_PDF_PAGES)
      throw new FileRejected(
        `Il PDF ha ${doc.numPages} pagine: oltre ${MAX_PDF_PAGES} va diviso in file più piccoli.`,
      );
    const items: PlacedText[] = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await withinDeadline(doc.getPage(p), deadline);
      const content = await withinDeadline(page.getTextContent(), deadline);
      for (const it of content.items) {
        deadline.check();
        if (!('str' in it) || !it.str) continue;
        const [, , c, d, e, f] = it.transform as number[];
        // L'altezza sulla pagina cresce verso il basso, come nelle righe riconosciute.
        items.push({
          page: p,
          x: e!,
          y: -f!,
          width: it.width,
          height: Math.hypot(c!, d!),
          text: it.str,
        });
      }
      page.cleanup();
    }
    return items;
  } finally {
    await task.destroy();
  }
}

/* Lettura --------------------------------------------------------------------------------------- */

const DOCUMENT_NAME = /\.(?:html?|xhtml|txt|text|docx|odt|pdf)$/i;
const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
export const isPdf = (b: Uint8Array) => PDF_MAGIC.every((c, i) => b[i] === c);

const LEGACY_WORD =
  'È un documento Word del vecchio formato (DOC): salvalo come DOCX, PDF o HTML e caricalo di nuovo.';
const RTF = 'È un documento RTF: salvalo come DOCX, PDF o HTML e caricalo di nuovo.';

/** Il vecchio Word (contenitore OLE) e l'RTF: si chiede di salvarli in un formato aperto. */
export function legacyDocumentMessage(bytes: Uint8Array): string | null {
  const ole = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
  if (ole.every((c, i) => bytes[i] === c)) return LEGACY_WORD;
  if (new TextDecoder('latin1').decode(bytes.subarray(0, 6)) === '{\\rtf1') return RTF;
  return null;
}

type Kind = 'html' | 'testo' | 'docx' | 'odt' | 'pdf';

async function blocksOf(
  kind: Kind,
  bytes: Uint8Array,
  deadline: Deadline,
  entries?: ZipEntry[],
): Promise<DocBlock[]> {
  switch (kind) {
    case 'html':
      return htmlBlocks(bytes, deadline);
    case 'testo':
      return textBlocks(decodeText(bytes).text, deadline);
    case 'docx':
    case 'odt':
      return officeBlocks(bytes, entries ?? listZip(bytes, WORD_ZIP), deadline);
    case 'pdf': {
      const lines = pageLines(await pdfItems(bytes, deadline), { spaces: 'gap', size: 'max' });
      const chars = lines.reduce((n, l) => n + l.text.length, 0);
      if (chars < 20)
        throw new FileRejected(
          'Il PDF non ha testo da leggere: è una scansione. Caricalo da solo: il testo si riconosce su questo computer, e le righe lette così sono da controllare.',
        );
      return pageLinesToBlocks(lines, { headings: true });
    }
  }
}

const FORMAT: Record<Kind, ReadFile['format']> = {
  html: 'documento-html',
  testo: 'documento-testo',
  docx: 'documento-word',
  odt: 'documento-odt',
  pdf: 'documento-pdf',
};

function result(
  format: ReadFile['format'],
  docs: NamedDocument[],
  deadline: Deadline,
  notes: string[],
): ReadFile {
  const records = docs.reduce((n, d) => n + d.records.length, 0);
  const tables = documentTables(docs, deadline);
  if (!tables.length) throw new FileRejected('Il documento non ha testo da importare.');
  return {
    format,
    tables,
    notes: [
      `Documento a sezioni: ${records === 1 ? 'una cartella' : `${records} cartelle`}, ${tables.length - 1} ${tables.length - 1 === 1 ? 'sezione' : 'sezioni'} con voci. Ogni sezione è un foglio, una riga per voce; il paziente si abbina dal codice fiscale o, se manca, da cognome, nome e data di nascita.`,
      ...notes,
    ],
  };
}

/** Un documento solo: HTML, testo, Word, ODT o PDF. */
export async function readDocument(
  kind: Kind,
  bytes: Uint8Array,
  deadline: Deadline,
  entries?: ZipEntry[],
  notes: string[] = [],
): Promise<ReadFile> {
  const blocks = await blocksOf(kind, bytes, deadline, entries);
  return result(
    FORMAT[kind],
    [{ name: null, records: documentRecords(blocks, deadline) }],
    deadline,
    notes,
  );
}

/** Il tipo di un documento dal nome (dentro uno ZIP) e, se serve, dal contenuto. */
function kindOf(name: string, bytes: Uint8Array): Kind | null {
  if (isPdf(bytes)) return 'pdf';
  if (/\.docx$/i.test(name)) return 'docx';
  if (/\.odt$/i.test(name)) return 'odt';
  if (/\.(?:html?|xhtml)$/i.test(name) || isHtml(bytes)) return 'html';
  if (/\.(?:txt|text)$/i.test(name)) return 'testo';
  return null;
}

/** Ci sono documenti a sezioni nello ZIP? (HTML, testo, Word, ODT, PDF) */
export function hasDocuments(entries: ZipEntry[]): boolean {
  return entries.some((e) => !e.name.endsWith('/') && DOCUMENT_NAME.test(e.name));
}

/**
 * Uno ZIP di documenti, un documento per paziente (D379). Si leggono le voci con un nome da
 * documento, una per una; un documento che non si legge, o un PDF senza testo, si salta con una
 * nota che dice quanti e perché, senza nomi di pazienti. Gli altri file si contano e si saltano.
 */
export async function readDocumentArchive(
  bytes: Uint8Array,
  entries: ZipEntry[],
  deadline: Deadline,
): Promise<ReadFile> {
  const files = entries.filter((e) => !e.name.endsWith('/') && DOCUMENT_NAME.test(e.name));
  const others = entries.filter((e) => !e.name.endsWith('/') && !DOCUMENT_NAME.test(e.name)).length;
  const declared = files.reduce((n, e) => n + e.size, 0);
  if (declared > MAX_UNCOMPRESSED_BYTES)
    throw new FileRejected(
      ARCHIVE_ZIP_WORDS.tooBig(Math.round(MAX_UNCOMPRESSED_BYTES / 1048576)),
      413,
    );
  const docs: NamedDocument[] = [];
  const skipped = new Map<string, number>();
  for (const e of files) {
    deadline.check();
    const data = readZipEntries(bytes, [e], () => true, deadline, ARCHIVE_ZIP_WORDS).get(e.name)!;
    const kind = kindOf(e.name, data);
    if (!kind) {
      skipped.set('formato non riconosciuto', (skipped.get('formato non riconosciuto') ?? 0) + 1);
      continue;
    }
    try {
      const blocks = await blocksOf(kind, data, deadline);
      docs.push({ name: e.name.split('/').pop()!, records: documentRecords(blocks, deadline) });
    } catch (err) {
      if (!(err instanceof FileRejected) || /tempo massimo/.test(err.message)) throw err;
      const why = /scansione/.test(err.message)
        ? 'PDF senza testo (scansioni: si caricano uno per volta)'
        : /password/.test(err.message)
          ? 'protetti da una password'
          : 'danneggiati o non leggibili';
      skipped.set(why, (skipped.get(why) ?? 0) + 1);
    }
  }
  if (!docs.length)
    throw new FileRejected(
      skipped.size
        ? `Nessun documento dell’archivio si legge: ${[...skipped].map(([w, n]) => `${n} ${w}`).join('; ')}.`
        : 'L’archivio non contiene documenti da importare.',
    );
  const notes = [
    `Archivio ZIP: ${docs.length} ${docs.length === 1 ? 'documento letto' : 'documenti letti'}.`,
    ...[...skipped].map(
      ([why, n]) => `${n} ${n === 1 ? 'documento saltato' : 'documenti saltati'}: ${why}.`,
    ),
    ...(others
      ? [
          `${others} ${others === 1 ? 'altro file saltato' : 'altri file saltati'}: non sono documenti.`,
        ]
      : []),
  ];
  return result('documenti-zip', docs, deadline, notes);
}
