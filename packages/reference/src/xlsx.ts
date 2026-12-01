import { unzipSync, zipSync } from 'fflate';

/**
 * Lettore minimo di file XLSX (Office Open XML, ECMA-376): legge il primo foglio come tabella di
 * testi. Basta per l'elenco ISTAT dei comuni; formule, stili e date non servono.
 */

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, e: string) => {
    if (e.startsWith('#x')) return String.fromCodePoint(parseInt(e.slice(2), 16));
    if (e.startsWith('#')) return String.fromCodePoint(Number(e.slice(1)));
    return ENTITIES[e]!;
  });
}

/** Testo di un elemento con eventuali «run» di testo formattato (<r><t>…</t></r>). */
function textOf(xml: string): string {
  let out = '';
  // <rPh> sono le letture fonetiche: non fanno parte del testo.
  const withoutPhonetic = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
  for (const m of withoutPhonetic.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g)) {
    out += decodeEntities(m[1] ?? '');
  }
  return out;
}

function attr(tag: string, name: string): string | undefined {
  return new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
}

/** «AB12» → indice di colonna 27 (da zero). */
export function columnIndex(ref: string): number {
  const letters = /^[A-Z]+/.exec(ref)?.[0] ?? '';
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function sheetPath(
  files: Record<string, Uint8Array>,
  dec: InstanceType<typeof TextDecoder>,
  name?: string,
): string {
  const workbook = files['xl/workbook.xml'];
  const rels = files['xl/_rels/workbook.xml.rels'];
  if (workbook && rels) {
    const sheets = dec.decode(workbook).match(/<sheet\b[^>]*>/g) ?? [];
    const sheet =
      name === undefined
        ? sheets[0]
        : sheets.find((s) => decodeEntities(attr(s, 'name') ?? '') === name);
    if (name !== undefined && !sheet) throw new Error(`foglio «${name}» non trovato`);
    const rid = sheet ? attr(sheet, 'r:id') : undefined;
    for (const rel of dec.decode(rels).match(/<Relationship\b[^>]*>/g) ?? []) {
      if (attr(rel, 'Id') === rid) {
        const target = attr(rel, 'Target')!;
        return target.startsWith('/') ? target.slice(1) : `xl/${target}`;
      }
    }
  }
  return 'xl/worksheets/sheet1.xml';
}

/**
 * Righe di un foglio, come testi; le celle vuote sono stringhe vuote. Per difetto il primo foglio;
 * con `sheet`, quello con quel nome (la checklist dell'accreditamento FSE ha i casi nel terzo, D305).
 */
export function readXlsx(
  bytes: Uint8Array,
  options: { sheet?: string } = {},
): { rows: string[][] } {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new Error('non è un archivio XLSX valido');
  }
  const dec = new TextDecoder('utf-8');
  const shared: string[] = [];
  const sst = files['xl/sharedStrings.xml'];
  if (sst) {
    for (const m of dec.decode(sst).matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)) {
      shared.push(textOf(m[1] ?? ''));
    }
  }
  const path = sheetPath(files, dec, options.sheet);
  const sheet = files[path];
  if (!sheet) throw new Error(`foglio non trovato nell'archivio: ${path}`);
  const rows: string[][] = [];
  // Prima la forma vuota <row …/>, perché l'altra non scavalchi la riga successiva.
  for (const rm of dec
    .decode(sheet)
    .matchAll(/<row\b([^>]*?)\/>|<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
    const rowTag = rm[1] ?? rm[2] ?? '';
    const rowNumber = Number(attr(rowTag, 'r') ?? rows.length + 1);
    while (rows.length < rowNumber - 1) rows.push([]);
    const cells: string[] = [];
    for (const cm of (rm[3] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const tag = cm[1]!;
      const body = cm[2] ?? '';
      const ref = attr(tag, 'r');
      const col = ref ? columnIndex(ref) : cells.length;
      const type = attr(tag, 't');
      let value = '';
      if (type === 'inlineStr') value = textOf(/<is>([\s\S]*?)<\/is>/.exec(body)?.[1] ?? '');
      else {
        const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
        if (v !== undefined) {
          value = type === 's' ? (shared[Number(v)] ?? '') : decodeEntities(v);
        }
      }
      while (cells.length < col) cells.push('');
      cells[col] = value;
    }
    rows.push(cells);
  }
  return { rows };
}

const escapeXml = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** «AB» dalla colonna 27 (da zero). */
function columnName(index: number): string {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/**
 * Scrive un file XLSX con un foglio di testi (celle «inlineStr»), per i file che il programma
 * consegna a terzi, come il report-checklist dell'accreditamento FSE (D305). Le righe sono quelle
 * date, dalla prima; le celle vuote non si scrivono.
 */
export function writeXlsx(sheet: string, rows: readonly (readonly string[])[]): Uint8Array {
  const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const sheetRows = rows
    .map((cells, r) => {
      const xml = cells
        .map((v, c) =>
          v === ''
            ? ''
            : `<c r="${columnName(c)}${r + 1}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(v)}</t></is></c>`,
        )
        .join('');
      return xml ? `<row r="${r + 1}">${xml}</row>` : '';
    })
    .join('');
  const files: Record<string, string> = {
    '[Content_Types].xml':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '</Types>',
    '_rels/.rels':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      `<Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/>` +
      '</Relationships>',
    'xl/workbook.xml':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      `<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets>` +
      `<sheet name="${escapeXml(sheet)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      `<Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/>` +
      '</Relationships>',
    'xl/worksheets/sheet1.xml':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      `<worksheet xmlns="${ns}"><sheetData>${sheetRows}</sheetData></worksheet>`,
  };
  const enc = new TextEncoder();
  return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, enc.encode(v)])));
}
