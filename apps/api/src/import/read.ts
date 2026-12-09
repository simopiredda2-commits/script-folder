import { sniffAttachmentType } from '@mmg/domain';
import { decodeText } from '@mmg/reference';
import { readCsvStrict } from './csv';
import { looksLikeDocumentText } from './document';
import {
  hasDocuments,
  isHtml,
  isPdf,
  legacyDocumentMessage,
  officeKind,
  readDocument,
  readDocumentArchive,
} from './document-formats';
import { readJsonFile } from './json';
import { MAX_FILE_BYTES } from './limits';
import { isDocumentName, readPssArchive, readPssDocument } from './pss-cda';
import { Deadline, FileRejected, type ReadFile } from './table';
import { readXlsxStrict } from './xlsx';
import { isZip, listZip } from './zip';

/**
 * Riconosce il tipo di un file caricato dal suo contenuto, mai dal nome, e lo legge in modalità
 * «file non fidato». Si leggono CSV e TSV (testo delimitato), XLSX, JSON (un elenco di oggetti,
 * oppure la nostra esportazione completa) e il Profilo Sanitario Sintetico in CDA2, da solo o in un
 * archivio ZIP di Profili, uno o più per paziente (D322). Gli altri formati hanno un messaggio che dice
 * che cosa fare.
 */
export function readImportFile(
  bytes: Uint8Array,
  options: {
    separator?: string | null;
    /** Le date con l'ora e gli orari come hh:mm nei fogli XLSX (il file del glucometro, D424). */
    times?: boolean;
  } = {},
  deadline = new Deadline(),
): ReadFile {
  if (bytes.length === 0) throw new FileRejected('Il file è vuoto.');
  if (bytes.length > MAX_FILE_BYTES)
    throw new FileRejected(
      `Il file supera ${MAX_FILE_BYTES / 1048576} MB: dividilo in file più piccoli (per esempio un file per menu, o per anni).`,
      413,
    );
  if (isZip(bytes)) {
    // Un foglio di calcolo ha le sue parti (XLSX, o ODS per il messaggio); un archivio di Profili
    // ha dei file .xml e nessuna di quelle.
    const entries = listZip(bytes);
    const names = new Set(entries.map((e) => e.name));
    const spreadsheet = ['xl/workbook.xml', '[Content_Types].xml', 'mimetype', 'content.xml'].some(
      (n) => names.has(n),
    );
    if (!spreadsheet && entries.some((e) => isDocumentName(e.name)))
      return readPssArchive(bytes, entries, deadline);
    const x = readXlsxStrict(bytes, deadline, { times: options.times });
    return { format: 'xlsx', tables: x.tables, date1904: x.date1904, notes: x.notes };
  }
  const media = sniffAttachmentType(bytes);
  if (media)
    throw new FileRejected(
      media === 'application/pdf'
        ? 'È un documento PDF: si legge con la lettura dei documenti (una cartella stampata) o nel browser (un referto di laboratorio).'
        : 'È un’immagine: un referto scansionato si legge nel browser, dall’importazione o dagli esami del paziente, e il medico ne conferma i valori.',
    );
  // JSON: il primo carattere visibile (dopo un eventuale BOM) apre un elenco o un oggetto.
  let k = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
  while (
    k < bytes.length &&
    (bytes[k] === 0x20 || bytes[k] === 0x09 || bytes[k] === 0x0a || bytes[k] === 0x0d)
  )
    k++;
  if (bytes[k] === 0x5b /* [ */ || bytes[k] === 0x7b /* { */) return readJsonFile(bytes, deadline);
  // XML: il primo carattere visibile apre un elemento; si legge solo il Profilo in CDA2.
  if (bytes[k] === 0x3c /* < */) return readPssDocument(bytes, deadline);
  const csv = readCsvStrict(bytes, options, deadline);
  return {
    format: 'csv',
    tables: [csv.table],
    encoding: csv.encoding,
    separator: csv.separator,
    notes: csv.notes,
  };
}

/** La nota di un testo riconosciuto nel browser da una scansione (D386). */
export const RECOGNIZED_NOTE =
  'Testo riconosciuto su questo computer da una scansione: il riconoscimento può sbagliare lettere e cifre. Controlla le righe prima di importarle.';

/**
 * Il file caricato, documenti compresi (D379, D386): una pagina HTML, un documento Word (DOCX) o
 * OpenDocument (ODT), un PDF con il testo, un testo a sezioni, o uno ZIP di questi, si leggono come
 * documenti a sezioni; il vecchio Word (DOC) e l'RTF hanno un messaggio che dice come salvarli. Il
 * resto va a `readImportFile`. Un separatore scelto dal medico vuol dire che il testo è un CSV.
 */
export async function readUpload(
  bytes: Uint8Array,
  options: { separator?: string | null; recognized?: boolean } = {},
  deadline = new Deadline(),
): Promise<ReadFile> {
  if (options.recognized && bytes.length > 0 && bytes.length <= MAX_FILE_BYTES) {
    const read = await readDocument('testo', bytes, deadline, undefined, [RECOGNIZED_NOTE]);
    return { ...read, format: 'documento-riconosciuto' };
  }
  if (bytes.length === 0 || bytes.length > MAX_FILE_BYTES)
    return readImportFile(bytes, options, deadline);
  const legacy = legacyDocumentMessage(bytes);
  if (legacy) throw new FileRejected(legacy);
  if (isPdf(bytes)) return readDocument('pdf', bytes, deadline);
  if (isZip(bytes)) {
    const entries = listZip(bytes);
    const office = officeKind(entries);
    if (office) return readDocument(office, bytes, deadline, entries);
    const names = new Set(entries.map((e) => e.name));
    const spreadsheet = ['xl/workbook.xml', '[Content_Types].xml', 'mimetype', 'content.xml'].some(
      (n) => names.has(n),
    );
    if (!spreadsheet && hasDocuments(entries)) return readDocumentArchive(bytes, entries, deadline);
    return readImportFile(bytes, options, deadline);
  }
  if (isHtml(bytes)) return readDocument('html', bytes, deadline);
  if (options.separator === undefined && !sniffAttachmentType(bytes)) {
    const text = decodeText(bytes.subarray(0, 256 * 1024)).text;
    const first = text.trimStart()[0];
    if (first !== '[' && first !== '{' && first !== '<' && looksLikeDocumentText(text))
      return readDocument('testo', bytes, deadline);
  }
  return readImportFile(bytes, options, deadline);
}
