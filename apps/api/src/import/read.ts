import { sniffAttachmentType } from '@mmg/domain';
import { readCsvStrict } from './csv';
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
  options: { separator?: string | null } = {},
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
    const x = readXlsxStrict(bytes, deadline);
    return { format: 'xlsx', tables: x.tables, date1904: x.date1904, notes: x.notes };
  }
  const media = sniffAttachmentType(bytes);
  if (media)
    throw new FileRejected(
      media === 'application/pdf'
        ? 'È un documento PDF: un referto di laboratorio in PDF si legge nel browser, dall’importazione o dagli esami del paziente, e il medico ne conferma i valori.'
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
